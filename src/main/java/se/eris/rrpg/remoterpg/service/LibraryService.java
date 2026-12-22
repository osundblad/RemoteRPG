package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.unit.DataSize;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.domain.LibraryLabel;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.LibraryImageDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;
import se.eris.rrpg.remoterpg.dto.LibraryPage;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import se.eris.rrpg.remoterpg.repository.LibraryLabelRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.IOException;
import java.io.OutputStream;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * The server-wide image library (see AccessControl.md): admins upload pictures and label them; anyone signed in
 * browses them by name and labels; a game master uses one in a campaign, which stores a copy among the campaign's own
 * images (reused if it is used again), so campaigns stay self-contained and never break when the library changes.
 * Who is an admin is decided by the caller (the web layer), as for the other admin actions.
 */
@Service
@Transactional
public class LibraryService {

    /** Images on one page of a search. */
    public static final int PAGE_SIZE = 60;
    /** The folder a campaign's copies of library images are put in. */
    static final String COPY_FOLDER = "Library";
    private static final int MAX_LABEL_LENGTH = 50;
    /** The most pictures one change of several (labels, trash, restore, delete) takes. */
    public static final int MAX_BATCH = 500;
    /** The most pictures one download of several takes, in one ZIP archive. */
    public static final int MAX_DOWNLOAD = 50;
    /** The most such an archive may hold, so that a few requests cannot fill the server's disk. */
    static final long MAX_DOWNLOAD_BYTES = 500L * 1024 * 1024;
    /** How long a deleted picture waits in the trash before it is deleted for good. */
    public static final Duration TRASH_TIME = Duration.ofDays(7);

    private final LibraryImageRepository library;
    private final LibraryLabelRepository labels;
    private final StoredImageRepository images;
    private final ImageService imageService;
    private final long maxUploadBytes;

    public LibraryService(LibraryImageRepository library, LibraryLabelRepository labels, StoredImageRepository images,
                          ImageService imageService,
                          @Value("${rrpg.library.max-upload:20MB}") DataSize maxUpload) {
        this.library = library;
        this.labels = labels;
        this.images = images;
        this.imageService = imageService;
        this.maxUploadBytes = maxUpload.toBytes();
    }

    // ---- Browsing -------------------------------------------------------------------------------------------------

    /**
     * The images whose name contains {@code name} (ignoring case; blank for any) and that carry every one of
     * {@code labelIds}, newest first, {@link #PAGE_SIZE} to a page from page 0.
     */
    @Transactional(readOnly = true)
    public @NonNull LibraryPage search(@Nullable String name, @Nullable Collection<UUID> labelIds, int page) {
        return search(name, labelIds, false, false, page);
    }

    /**
     * As {@link #search(String, Collection, int)}; with {@code unlabeled} only the images with no label (the labels
     * asked for are then not looked at), and with {@code trash} those in the trash instead of the library, the last
     * deleted first. Who may see the trash is decided by the caller.
     */
    @Transactional(readOnly = true)
    public @NonNull LibraryPage search(@Nullable String name, @Nullable Collection<UUID> labelIds, boolean unlabeled,
                                       boolean trash, int page) {
        String pattern = "%" + (name == null ? "" : LikePatterns.escape(name.trim().toLowerCase(Locale.ROOT))) + "%";
        List<UUID> wanted = labelIds == null || unlabeled ? List.of() : labelIds.stream().distinct().toList();
        // An empty list cannot be bound to "in"; with no labels wanted the condition is not looked at anyway.
        List<UUID> bound = wanted.isEmpty() ? List.of(new UUID(0, 0)) : wanted;
        Slice<LibraryImageRepository.Row> rows = library.search(pattern, bound, wanted.size(), unlabeled, trash,
                PageRequest.of(Math.max(0, page), PAGE_SIZE));
        Map<UUID, List<LibraryImageDto.Label>> labelsOf = new LinkedHashMap<>();
        List<UUID> ids = rows.getContent().stream().map(LibraryImageRepository.Row::id).toList();
        if (!ids.isEmpty()) {
            for (LibraryImageRepository.LabelOf l : library.labelsOf(ids)) {
                labelsOf.computeIfAbsent(l.imageId(), k -> new ArrayList<>())
                        .add(new LibraryImageDto.Label(l.labelId(), l.labelName()));
            }
        }
        List<LibraryImageDto> found = rows.getContent().stream()
                .map(r -> new LibraryImageDto(r.id(), r.name(), r.contentType(), r.width(), r.height(),
                        labelsOf.getOrDefault(r.id(), List.of()), r.createdAt(), r.trashedAt()))
                .toList();
        return new LibraryPage(found, rows.hasNext());
    }

    /** Every label, by name, with how many images carry it. */
    @Transactional(readOnly = true)
    public List<LibraryLabelDto> labels() {
        return labels.describeAll();
    }

    /**
     * A library image's content type, without loading the picture: for serving a small copy that is cached. One in the
     * trash only with {@code trashToo} (for those who may see the trash).
     */
    @Transactional(readOnly = true)
    public @NonNull String contentType(UUID id, boolean trashToo) {
        return (trashToo ? library.contentTypeOfAny(id) : library.contentTypeOf(id))
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** A library image with its bytes, to serve it; one in the trash only with {@code trashToo}. */
    @Transactional(readOnly = true)
    public @NonNull LibraryImage image(UUID id, boolean trashToo) {
        return library.findById(id)
                .filter(i -> trashToo || i.getTrashedAt() == null)
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /**
     * Writes the pictures with these ids, in the library (or in the trash too, with {@code trashToo}), into a ZIP
     * archive: at most {@link #MAX_DOWNLOAD}, of at most {@link #MAX_DOWNLOAD_BYTES} together. Each is named after the
     * picture, with what a file name cannot hold made _, and a number after a name already used ("goblin (2).png").
     * The pictures are read one at a time, so they are not all held in memory at once.
     */
    @Transactional(readOnly = true)
    public void download(Collection<UUID> ids, boolean trashToo, OutputStream out) throws IOException {
        List<UUID> wanted = ids.stream().distinct().toList();
        if (wanted.isEmpty() || wanted.size() > MAX_DOWNLOAD) {
            throw Errors.badRequest("Download 1 to " + MAX_DOWNLOAD + " pictures at a time");
        }
        ZipOutputStream zip = new ZipOutputStream(out);
        Set<String> used = new HashSet<>();
        long total = 0;
        for (UUID id : wanted) {
            LibraryImageRepository.Row row = library.describe(id)
                    .filter(r -> trashToo || r.trashedAt() == null)
                    .orElseThrow(() -> Errors.notFound("Image not found"));
            byte[] data = library.dataOf(id).orElseThrow(() -> Errors.notFound("Image not found"));
            total += data.length;
            if (total > MAX_DOWNLOAD_BYTES) {
                throw Errors.badRequest("Those pictures are too large to download at once; choose fewer");
            }
            zip.putNextEntry(stored(entryName(row.name(), row.contentType(), used), data));
            zip.write(data);
            zip.closeEntry();
        }
        zip.finish();
    }

    // ---- Changing the library (admins) ----------------------------------------------------------------------------

    /**
     * Adds a picture to the library, named {@code name} (or after its file when nothing is left of it once trimmed, as
     * {@link ImageService#pictureName} trims) and carrying the given labels.
     * Only PNG, JPEG, GIF and WebP pictures are taken, of up to the configured size.
     */
    public @NonNull LibraryImageDto upload(MultipartFile file, String name, @Nullable Collection<UUID> labelIds,
                                           UUID uploadedBy) {
        ImageService.Upload upload = ImageService.readImage(file, maxUploadBytes,
                "Library images may be up to " + DataSize.ofBytes(maxUploadBytes).toMegabytes() + " MB");
        String given = ImageService.pictureName(name);
        String named = given.isEmpty() ? ImageService.nameFromFilename(file.getOriginalFilename()) : given;
        int[] size = ImageService.dimensions(upload.data());
        LibraryImage image = new LibraryImage(named, upload.contentType(), upload.data(),
                size == null ? null : size[0], size == null ? null : size[1], uploadedBy);
        if (labelIds != null) {
            for (UUID labelId : labelIds) {
                image.getLabels().add(label(labelId));
            }
        }
        return describe(library.save(image));
    }

    public @NonNull LibraryImageDto rename(UUID imageId, String name) {
        LibraryImage image = image(imageId, false);
        image.setName(cleanName(name));
        return describe(image);
    }

    /** Moves the picture to the trash (see {@link #trash}). */
    public void delete(UUID imageId) {
        trash(List.of(imageId));
    }

    /**
     * Moves the pictures to the trash, where they wait {@link #TRASH_TIME} before they are deleted for good: they leave
     * the searches and the label counts, and campaigns can no longer take a copy, but they can be restored. Campaigns
     * that used them keep their copies. How many went.
     */
    public int trash(Collection<UUID> imageIds) {
        List<LibraryImage> images = live(imageIds);
        Instant now = Instant.now();
        images.forEach(i -> i.setTrashedAt(now));
        return images.size();
    }

    /** Puts pictures in the trash back in the library, with the labels they had; as they are now. */
    public @NonNull List<LibraryImageDto> restore(Collection<UUID> imageIds) {
        List<UUID> wanted = batch(imageIds);
        List<LibraryImage> images = library.findTrashed(wanted);
        if (images.size() != wanted.size()) {
            throw Errors.notFound("Some of those pictures are not in the trash");
        }
        images.forEach(i -> i.setTrashedAt(null));
        return images.stream().map(LibraryService::describe).toList();
    }

    /**
     * Deletes pictures in the trash for good, before their time is up; only pictures in the trash. How many went.
     */
    public int deleteForGood(Collection<UUID> imageIds) {
        List<UUID> wanted = batch(imageIds);
        List<LibraryImage> images = library.findTrashed(wanted);
        if (images.size() != wanted.size()) {
            throw Errors.conflict("Only pictures in the trash can be deleted for good");
        }
        library.deleteAll(images);
        return images.size();
    }

    /** Deletes the pictures that have been in the trash for longer than {@link #TRASH_TIME}; how many went. */
    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT10M")
    public int emptyTrash() {
        List<UUID> old = library.trashedBefore(Instant.now().minus(TRASH_TIME));
        if (!old.isEmpty()) {
            library.deleteAllByIdInBatch(old);
        }
        return old.size();
    }

    /**
     * Puts the labels {@code add} on every one of the pictures and takes {@code remove} off them, in one change; the
     * pictures as they are now, in the order asked for. A label may not be both added and taken off.
     */
    public @NonNull List<LibraryImageDto> changeLabels(Collection<UUID> imageIds, Collection<UUID> add,
                                                       Collection<UUID> remove) {
        if (add.stream().anyMatch(remove::contains)) {
            throw Errors.badRequest("A label cannot be both put on and taken off");
        }
        List<LibraryImage> images = live(imageIds);
        List<LibraryLabel> adding = add.stream().distinct().map(this::label).toList();
        Set<UUID> removing = Set.copyOf(remove);
        Map<UUID, LibraryImage> byId = new LinkedHashMap<>();
        for (LibraryImage image : images) {
            image.getLabels().addAll(adding);
            image.getLabels().removeIf(l -> removing.contains(l.getId()));
            byId.put(image.getId(), image);
        }
        return imageIds.stream().distinct().map(byId::get).map(LibraryService::describe).toList();
    }

    public @NonNull LibraryImageDto addLabel(UUID imageId, UUID labelId) {
        LibraryImage image = image(imageId, false);
        image.getLabels().add(label(labelId));
        return describe(image);
    }

    public @NonNull LibraryImageDto removeLabel(UUID imageId, UUID labelId) {
        LibraryImage image = image(imageId, false);
        image.getLabels().removeIf(l -> l.getId().equals(labelId));
        return describe(image);
    }

    /** A new label; its name must differ from every other label's, ignoring case. */
    public @NonNull LibraryLabelDto createLabel(String name) {
        String named = labelName(name);
        if (labels.existsByNameIgnoreCase(named)) {
            throw Errors.conflict("There is already a label called " + named);
        }
        return new LibraryLabelDto(labels.save(new LibraryLabel(named)).getId(), named, 0);
    }

    /** Renames a label; images carry it by its id, so they need no change. */
    public @NonNull LibraryLabelDto renameLabel(UUID labelId, String name) {
        LibraryLabel label = label(labelId);
        String named = labelName(name);
        if (labels.existsByNameIgnoreCaseAndIdNot(named, labelId)) {
            throw Errors.conflict("There is already a label called " + named);
        }
        label.setName(named);
        return labels.describeAll().stream().filter(l -> l.id().equals(labelId)).findFirst()
                .map(l -> new LibraryLabelDto(l.id(), named, l.count()))
                .orElseThrow();
    }

    /** Deletes a label, taking it off every image that carried it. */
    public void deleteLabel(UUID labelId) {
        labels.delete(label(labelId));
    }

    /** Deletes every label no image carries, to tidy up; how many went. */
    public int deleteUnusedLabels() {
        return labels.deleteUnused();
    }

    // ---- Using an image in a campaign -----------------------------------------------------------------------------

    /**
     * The campaign's copy of a library image for this use (an object, a token or a background), made the first time:
     * the image id to use in the campaign. A game master may copy any; a player only a picture for a token, within the
     * same limits as a player's own uploads.
     */
    public UUID copyToCampaign(ParticipantPrincipal actor, UUID sessionId, UUID libraryImageId, ImageType type) {
        Authorization.requireMember(actor, sessionId);
        if (!actor.isGm() && type != ImageType.TOKEN) {
            throw Errors.forbidden("Players may only use library pictures for tokens");
        }
        var existing = images.findFirstBySessionIdAndLibraryImageIdAndType(sessionId, libraryImageId, type);
        if (existing.isPresent()) {
            return existing.get().getId();
        }
        LibraryImage source = image(libraryImageId, false);
        if (!actor.isGm()) {
            if (source.getData().length > ImageService.MAX_PLAYER_UPLOAD_BYTES) {
                throw Errors.badRequest("Players may use pictures of up to " + ImageService.MAX_PLAYER_UPLOAD_MB
                        + " MB");

            }
            imageService.requirePlayerRoom(sessionId, source.getData(),
                    "The campaign's images are full; ask the game master to add the picture");
        }
        StoredImage copy = new StoredImage(sessionId, source.getName(), type, source.getContentType());
        copy.setFolder(COPY_FOLDER);
        copy.setLibraryImageId(source.getId());
        return imageService.save(copy, source.getData()).getId();
    }

    // ---- Helpers --------------------------------------------------------------------------------------------------

    /** The pictures with these ids in the library, at most {@link #MAX_BATCH}; refused when one of them is not. */
    private @NonNull List<LibraryImage> live(Collection<UUID> imageIds) {
        List<UUID> wanted = batch(imageIds);
        List<LibraryImage> images = library.findLive(wanted);
        if (images.size() != wanted.size()) {
            throw Errors.notFound("Image not found");
        }
        return images;
    }

    private static List<UUID> batch(Collection<UUID> imageIds) {
        List<UUID> wanted = imageIds.stream().distinct().toList();
        if (wanted.isEmpty() || wanted.size() > MAX_BATCH) {
            throw Errors.badRequest("Choose 1 to " + MAX_BATCH + " pictures");
        }
        return wanted;
    }

    /**
     * The name a picture gets in a downloaded archive: its name made a file name, with the extension of its type, and a
     * number when the name (ignoring case) is already in {@code used}, which it is then added to.
     */
    static String entryName(String name, String contentType, Set<String> used) {
        String base = Zips.fileName(name, "picture", "");
        String extension = extensionOf(contentType);
        String named = base + extension;
        for (int n = 2; !used.add(named.toLowerCase(Locale.ROOT)); n++) {
            named = base + " (" + n + ")" + extension;
        }
        return named;
    }

    private static String extensionOf(String contentType) {
        return switch (contentType) {
            case "image/png" -> ".png";
            case "image/jpeg" -> ".jpg";
            case "image/gif" -> ".gif";
            case "image/webp" -> ".webp";
            default -> ".bin";
        };
    }

    /** An entry stored as it is: pictures are compressed already. */
    private static ZipEntry stored(String name, byte[] data) {
        ZipEntry entry = new ZipEntry(name);
        CRC32 crc = new CRC32();
        crc.update(data);
        entry.setMethod(ZipEntry.STORED);
        entry.setSize(data.length);
        entry.setCompressedSize(data.length);
        entry.setCrc(crc.getValue());
        return entry;
    }

    private @NonNull LibraryLabel label(UUID labelId) {
        return labels.findById(labelId).orElseThrow(() -> Errors.notFound("Label not found"));
    }

    private static @NonNull LibraryImageDto describe(LibraryImage image) {
        return new LibraryImageDto(image.getId(), image.getName(), image.getContentType(), image.getWidth(),
                image.getHeight(), image.getLabels().stream()
                .sorted(Comparator.comparing(l -> l.getName().toLowerCase(Locale.ROOT)))
                .map(l -> new LibraryImageDto.Label(l.getId(), l.getName()))
                .toList(), image.getCreatedAt(), image.getTrashedAt());
    }

    private static String cleanName(String name) {
        String named = ImageService.pictureName(name);
        if (named.isEmpty()) {
            throw Errors.badRequest("A name is needed");
        }
        return named;
    }

    private static String labelName(@Nullable String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_LABEL_LENGTH) {
            throw Errors.badRequest("A label's name is 1 to " + MAX_LABEL_LENGTH + " characters");
        }
        return trimmed;
    }
}
