package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.jspecify.annotations.NonNull;
import org.springframework.http.CacheControl;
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
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.dto.LabelRequest;
import se.eris.rrpg.remoterpg.dto.LibraryAccessDto;
import se.eris.rrpg.remoterpg.dto.LibraryImageDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;
import se.eris.rrpg.remoterpg.dto.LibraryPage;
import se.eris.rrpg.remoterpg.dto.RenameImageRequest;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.SamplePictures;
import se.eris.rrpg.remoterpg.service.Thumbnails;

import java.security.Principal;
import java.time.Duration;
import java.util.List;
import java.util.UUID;

/**
 * The image library (see AccessControl.md): anyone signed in (with an account, or a campaign login) browses it; admins
 * change it. Signing in is required by the security configuration for all of /api.
 */
@RestController
@RequestMapping("/api/library")
public class LibraryController {

    private final LibraryService library;
    private final Authorization authorization;
    private final UserAccess users;
    private final Thumbnails thumbnails;
    private final SamplePictures samples;

    public LibraryController(LibraryService library, Authorization authorization, UserAccess users,
                             Thumbnails thumbnails, SamplePictures samples) {
        this.library = library;
        this.authorization = authorization;
        this.users = users;
        this.thumbnails = thumbnails;
        this.samples = samples;
    }

    /** What the caller may do with the library. */
    @GetMapping
    public @NonNull LibraryAccessDto access(Principal principal) {
        return new LibraryAccessDto(authorization.libraryEditor(principal));
    }

    /** Images whose name contains {@code name} and that carry every label in {@code label}, newest first. */
    @GetMapping("/images")
    public LibraryPage search(@RequestParam(required = false) String name,
                              @RequestParam(value = "label", required = false) List<UUID> labels,
                              @RequestParam(defaultValue = "0") int page) {
        return library.search(name, labels, page);
    }

    /** A library image's bytes; with {@code size}, a small copy for lists. */
    @GetMapping("/images/{imageId}")
    public ResponseEntity<byte[]> image(@PathVariable UUID imageId, @RequestParam(required = false) Integer size) {
        return ImageResponses.of(imageId, library.contentType(imageId), () -> library.image(imageId).getData(), size,
                thumbnails);
    }

    /** The sample pictures that come with the app, shown next to the library's own. */
    @GetMapping("/samples")
    public List<SamplePictureDto> samples() {
        return samples.list();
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

    @PostMapping(value = "/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public LibraryImageDto upload(@RequestParam("file") MultipartFile file,
                                  @RequestParam(required = false) String name,
                                  @RequestParam(value = "label", required = false) List<UUID> labels,
                                  Principal principal, HttpServletRequest request) {
        authorization.requireLibraryEditor(principal);
        return library.upload(file, name, labels, users.currentUserId(request).orElse(null));
    }

    @PatchMapping("/images/{imageId}")
    public LibraryImageDto rename(@PathVariable UUID imageId, @Valid @RequestBody RenameImageRequest body,
                                  Principal principal) {
        authorization.requireLibraryEditor(principal);
        return library.rename(imageId, body.name());
    }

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

    /** Deletes the labels no image carries; answers how many went. */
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
