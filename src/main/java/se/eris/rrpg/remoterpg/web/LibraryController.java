package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.apache.catalina.connector.ClientAbortException;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.dto.LabelRequest;
import se.eris.rrpg.remoterpg.dto.LibraryAccessDto;
import se.eris.rrpg.remoterpg.dto.LibraryImageDto;
import se.eris.rrpg.remoterpg.dto.LibraryImagesRequest;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabelsRequest;
import se.eris.rrpg.remoterpg.dto.LibraryLabeledDto;
import se.eris.rrpg.remoterpg.dto.LibraryPage;
import se.eris.rrpg.remoterpg.dto.LibraryPartDto;
import se.eris.rrpg.remoterpg.dto.LibraryUploadedDto;
import se.eris.rrpg.remoterpg.dto.RenameImageRequest;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.SamplePictures;

import java.io.IOException;
import java.security.Principal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * The image library (see AccessControl.md): anyone signed in (with an account, or a campaign login) browses it; admins
 * change it. Signing in is required by the security configuration for all of /api.
 */
@Slf4j
@RestController
@RequestMapping("/api/library")
public class LibraryController {

    private final LibraryService library;
    private final Authorization authorization;
    private final UserAccess users;
    private final ImageResponses imageResponses;
    private final SamplePictures samples;
    private final LibraryDownloads downloads;
    private final LetIn letIn;

    public LibraryController(LibraryService library, Authorization authorization, UserAccess users,
                             ImageResponses imageResponses, SamplePictures samples, LibraryDownloads downloads,
                             LetIn letIn) {
        this.library = library;
        this.authorization = authorization;
        this.users = users;
        this.imageResponses = imageResponses;
        this.samples = samples;
        this.downloads = downloads;
        this.letIn = letIn;
    }

    /** What the caller may do with the library. */
    @GetMapping
    public @NonNull LibraryAccessDto access(Principal principal) {
        return new LibraryAccessDto(authorization.libraryEditor(principal), authorization.mayHost(principal));
    }

    /**
     * Images whose name contains {@code name} and that carry every label in {@code label} (or with {@code unlabeled}
     * no label), newest first; with {@code trash}, for those who may change the library, the pictures in the trash.
     */
    @GetMapping("/images")
    public LibraryPage search(@RequestParam(required = false) String name,
                              @RequestParam(value = "label", required = false) List<UUID> labels,
                              @RequestParam(defaultValue = "false") boolean unlabeled,
                              @RequestParam(defaultValue = "false") boolean trash,
                              @RequestParam(defaultValue = "0") int page, Principal principal) {
        if (trash) {
            authorization.requireLibraryEditor(principal);
        }
        return library.search(name, labels, unlabeled, trash, page);
    }

    /**
     * A library image's bytes; with {@code size}, a small copy for lists. One in the trash only for those who may
     * change the library.
     */
    @GetMapping("/images/{imageId}")
    public ResponseEntity<InputStreamResource> image(@PathVariable UUID imageId,
                                                     @RequestParam(required = false) Integer size,
                                                     Principal principal) {
        boolean trashToo = authorization.libraryEditor(principal);
        return imageResponses.ofLibrary(imageId, library.contentType(imageId, trashToo),
                () -> library.image(imageId, trashToo).getData(), size);
    }

    /**
     * Several library images, and samples by their keys, as one ZIP archive (see {@link LibraryService#download}),
     * saved as library-2026-12-22.zip; one in the trash only for those who may change the library. It is sent as it is
     * written, each picture read in a transaction of its own, so nothing is kept on the server's disk and no database
     * connection is held while a client reads slowly; {@link LibraryDownloads} limits how many are under way and how
     * long and slowly each may go. Before each picture the request must still count as it was let in ({@link LetIn}): a
     * download outlives no block, sign-out or role taken away. Only for approved users (anyone without the sign-in
     * gate), one at a time each: a guest or a pending user downloads one picture at a time. HEAD is refused: it would
     * read every picture from the database to send none of them.
     */
    @GetMapping("/images/download")
    public void download(@RequestParam(value = "id", required = false) @Nullable List<UUID> ids,
                         @RequestParam(value = "sample", required = false) @Nullable List<String> sampleKeys,
                         Principal principal, HttpServletRequest request, HttpServletResponse response)
            throws IOException {
        if (HttpMethod.HEAD.matches(request.getMethod())) {
            response.setHeader(HttpHeaders.ALLOW, "GET");
            throw new ResponseStatusException(HttpStatus.METHOD_NOT_ALLOWED, "Download the archive with GET");
        }
        authorization.requireHost(principal);
        boolean trashToo = authorization.libraryEditor(principal);
        String caller = users.currentUserId(request).map(id -> "u:" + id)
                .orElseGet(() -> LibraryDownloads.callerOf(request, principal));
        downloads.run(caller, response::getOutputStream, out -> {
            LibraryService.Download download = library.download(whole(ids), orNone(sampleKeys), trashToo);
            ZipDownloads.attach(response, "library-" + LocalDate.now(ZoneOffset.UTC) + ".zip");
            response.setContentLengthLong(download.size());
            try {
                LibraryService.write(download, entry -> {
                    letIn.require(request);
                    return library.downloadData(entry, trashToo);
                }, out);
            } catch (IOException | RuntimeException e) {
                // Once the answer has begun a stop can only cut it off, short of the size it gave, as a client gone
                // (in one line of the log): the browser sees the download fail
                if (!response.isCommitted()) {
                    // The error that answers instead is not the archive's size: Spring's error handling keeps it
                    response.setContentLengthLong(-1);
                    throw e;
                }
                log.info("A download of library pictures stopped part-way: {}", e.toString());
                // Not with its cause: a refusal would be answered as one, into the archive
                throw new ClientAbortException("The download stopped part-way");
            }
        });
    }

    /**
     * The archives the whole library is downloaded as, for {@link #download} one after the other: only for those who
     * may change the library and may download several pictures at once.
     */
    @GetMapping("/parts")
    public List<LibraryPartDto> parts(Principal principal) {
        authorization.requireLibraryEditor(principal);
        authorization.requireHost(principal);
        return library.parts();
    }

    /** The ids given; an empty one, as in {@code id=,}, is refused. */
    private static List<UUID> whole(@Nullable List<UUID> given) {
        if (given != null && given.stream().anyMatch(Objects::isNull)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "An id is empty");
        }
        return orNone(given);
    }

    private static <T> List<T> orNone(@Nullable List<T> given) {
        return given == null ? List.of() : given;
    }

    /** The sample pictures that come with the app, with their labels, shown next to the library's own. */
    @GetMapping("/samples")
    public List<SamplePictureDto> samples() {
        return library.samples();
    }

    /** A sample picture's bytes, which change only with a new version of the app. */
    @GetMapping("/samples/{key}")
    public ResponseEntity<byte[]> sample(@PathVariable String key) {
        byte[] data = samples.data(key);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("image/webp"))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate())
                .body(data);
    }

    @GetMapping("/labels")
    public List<LibraryLabelDto> labels() {
        return library.labels();
    }

    /** Adds a picture, or puts the labels on the one the library has already (see {@link LibraryService#upload}). */
    @PostMapping(value = "/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public LibraryUploadedDto upload(@RequestParam("file") MultipartFile file,
                                  @RequestParam(required = false) String name,
                                  @RequestParam(value = "label", required = false) List<UUID> labels,
                                  Principal principal, HttpServletRequest request) {
        authorization.requireLibraryEditor(principal);
        return library.upload(file, name, whole(labels), users.currentUserId(request).orElse(null));
    }

    @PatchMapping("/images/{imageId}")
    public LibraryImageDto rename(@PathVariable UUID imageId, @Valid @RequestBody RenameImageRequest body,
                                  Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.rename(imageId, body.name());
    }

    /** Moves the picture to the trash, where it waits some days ({@code TrashTimes}) before it is deleted for good. */
    @DeleteMapping("/images/{imageId}")
    public void delete(@PathVariable UUID imageId, Principal principal) {
        authorization.requireLibraryEditor(principal);
        library.delete(imageId);
    }

    @PutMapping("/images/{imageId}/labels/{labelId}")
    public LibraryImageDto addLabel(@PathVariable UUID imageId, @PathVariable UUID labelId, Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.addLabel(imageId, labelId);
    }

    @DeleteMapping("/images/{imageId}/labels/{labelId}")
    public LibraryImageDto removeLabel(@PathVariable UUID imageId, @PathVariable UUID labelId,
                                       Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.removeLabel(imageId, labelId);
    }

    /** Puts labels on several pictures and samples and takes others off them at once; the pictures as they are now. */
    @PostMapping("/images/labels")
    public LibraryLabeledDto changeLabels(@Valid @RequestBody LibraryLabelsRequest body, Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.changeLabels(body.imageIds(), orNone(body.sampleKeys()), body.add(), body.remove());
    }

    /** Moves several pictures to the trash; how many went. */
    @PostMapping("/images/trash")
    public int trash(@Valid @RequestBody LibraryImagesRequest body, Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.trash(body.ids());
    }

    /** Puts pictures in the trash back in the library; the pictures as they are now. */
    @PostMapping("/images/restore")
    public List<LibraryImageDto> restore(@Valid @RequestBody LibraryImagesRequest body, Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.restore(body.ids());
    }

    /** Deletes pictures in the trash for good; how many went. */
    @PostMapping("/images/delete")
    public int deleteForGood(@Valid @RequestBody LibraryImagesRequest body, Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.deleteForGood(body.ids());
    }

    @PostMapping("/labels")
    public LibraryLabelDto createLabel(@Valid @RequestBody LabelRequest body, Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.createLabel(body.name());
    }

    @PatchMapping("/labels/{labelId}")
    public LibraryLabelDto renameLabel(@PathVariable UUID labelId, @Valid @RequestBody LabelRequest body,
                                       Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.renameLabel(labelId, body.name());
    }

    /** Deletes the labels no image and no sample carries; answers how many went. */
    @DeleteMapping("/labels/unused")
    public int deleteUnusedLabels(Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.deleteUnusedLabels();
    }

    @DeleteMapping("/labels/{labelId}")
    public void deleteLabel(@PathVariable UUID labelId, Principal principal) {
        authorization.requireLibraryEditor(principal);
        library.deleteLabel(labelId);
    }
}
