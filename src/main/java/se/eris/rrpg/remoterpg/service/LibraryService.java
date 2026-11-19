package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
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
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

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

    private final LibraryImageRepository library;
    private final LibraryLabelRepository labels;
    private final StoredImageRepository images;
    private final long maxUploadBytes;
    private final long playerCampaignLimitBytes;

    public LibraryService(LibraryImageRepository library, LibraryLabelRepository labels, StoredImageRepository images,
                          @Value("${rrpg.library.max-upload:20MB}") DataSize maxUpload,
                          @Value("${rrpg.images.player-campaign-limit:1GB}") DataSize playerCampaignLimit) {
        this.library = library;
        this.labels = labels;
        this.images = images;
        this.maxUploadBytes = maxUpload.toBytes();
        this.playerCampaignLimitBytes = playerCampaignLimit.toBytes();
    }

    // ---- Browsing -------------------------------------------------------------------------------------------------

    /**
     * The images whose name contains {@code name} (ignoring case; blank for any) and that carry every one of
     * {@code labelIds}, newest first, {@link #PAGE_SIZE} to a page from page 0.
     */
    @Transactional(readOnly = true)
    public LibraryPage search(String name, Collection<UUID> labelIds, int page) {
        String pattern = "%" + (name == null ? "" : escapeLike(name.trim().toLowerCase())) + "%";
        List<UUID> wanted = labelIds == null ? List.of() : labelIds.stream().distinct().toList();
        // An empty list cannot be bound to "in"; with no labels wanted the condition is not looked at anyway.
        List<UUID> bound = wanted.isEmpty() ? List.of(new UUID(0, 0)) : wanted;
        Slice<LibraryImageRepository.Row> rows = library.search(pattern, bound, wanted.size(),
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
                        labelsOf.getOrDefault(r.id(), List.of()), r.createdAt()))
                .toList();
        return new LibraryPage(found, rows.hasNext());
    }

    /** Every label, by name, with how many images carry it. */
    @Transactional(readOnly = true)
    public List<LibraryLabelDto> labels() {
        return labels.describeAll();
    }

    /** A library image with its bytes, to serve it. */
    @Transactional(readOnly = true)
    public LibraryImage image(UUID id) {
        return library.findById(id).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    // ---- Changing the library (admins) ----------------------------------------------------------------------------

    /**
     * Adds a picture to the library, named {@code name} (or after its file when blank) and carrying the given labels.
     * Only PNG, JPEG, GIF and WebP pictures are taken, of up to the configured size.
     */
    public LibraryImageDto upload(MultipartFile file, String name, Collection<UUID> labelIds, UUID uploadedBy) {
        if (file == null || file.isEmpty()) {
            throw Errors.badRequest("Empty file");
        }
        if (file.getSize() > maxUploadBytes) {
            throw Errors.badRequest("Library images may be up to " + DataSize.ofBytes(maxUploadBytes).toMegabytes()
                    + " MB");
        }
        byte[] data;
        try {
            data = file.getBytes();
        } catch (IOException e) {
            throw Errors.badRequest("Could not read upload");
        }
        String contentType = ImageService.detectContentType(data);
        if (contentType == null) {
            throw Errors.badRequest("Only PNG, JPEG, GIF and WebP images are supported");
        }
        String named = name == null || name.isBlank()
                ? ImageService.nameFromFilename(file.getOriginalFilename())
                : cleanName(name);
        int[] size = dimensions(data);
        LibraryImage image = new LibraryImage(named, contentType, data, size == null ? null : size[0],
                size == null ? null : size[1], uploadedBy);
        if (labelIds != null) {
            for (UUID labelId : labelIds) {
                image.getLabels().add(label(labelId));
            }
        }
        return describe(library.save(image));
    }

    public LibraryImageDto rename(UUID imageId, String name) {
        LibraryImage image = image(imageId);
        image.setName(cleanName(name));
        return describe(image);
    }

    /** Removes the picture from the library; campaigns that used it keep their copies. */
    public void delete(UUID imageId) {
        library.delete(image(imageId));
    }

    public LibraryImageDto addLabel(UUID imageId, UUID labelId) {
        LibraryImage image = image(imageId);
        image.getLabels().add(label(labelId));
        return describe(image);
    }

    public LibraryImageDto removeLabel(UUID imageId, UUID labelId) {
        LibraryImage image = image(imageId);
        image.getLabels().removeIf(l -> l.getId().equals(labelId));
        return describe(image);
    }

    /** A new label; its name must differ from every other label's, ignoring case. */
    public LibraryLabelDto createLabel(String name) {
        String named = labelName(name);
        if (labels.existsByNameIgnoreCase(named)) {
            throw Errors.conflict("There is already a label called " + named);
        }
        return new LibraryLabelDto(labels.save(new LibraryLabel(named)).getId(), named, 0);
    }

    /** Renames a label; images carry it by its id, so they need no change. */
    public LibraryLabelDto renameLabel(UUID labelId, String name) {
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
        Access.requireMember(actor, sessionId);
        if (!actor.isGm() && type != ImageType.TOKEN) {
            throw Errors.forbidden("Players may only use library pictures for tokens");
        }
        var existing = images.findFirstBySessionIdAndLibraryImageIdAndType(sessionId, libraryImageId, type);
        if (existing.isPresent()) {
            return existing.get().getId();
        }
        LibraryImage source = image(libraryImageId);
        if (!actor.isGm()) {
            if (source.getData().length > ImageService.MAX_PLAYER_UPLOAD_BYTES) {
                throw Errors.badRequest("Players may use pictures of up to 10 MB");
            }
            if (images.totalBytesBySessionId(sessionId) + source.getData().length > playerCampaignLimitBytes) {
                throw Errors.badRequest("The campaign's images are full; ask the game master to add the picture");
            }
        }
        StoredImage copy = new StoredImage(sessionId, source.getName(), type, source.getContentType(),
                source.getData());
        copy.setFolder(COPY_FOLDER);
        copy.setLibraryImageId(source.getId());
        return images.save(copy).getId();
    }

    // ---- Helpers --------------------------------------------------------------------------------------------------

    private LibraryLabel label(UUID labelId) {
        return labels.findById(labelId).orElseThrow(() -> Errors.notFound("Label not found"));
    }

    private static LibraryImageDto describe(LibraryImage image) {
        return new LibraryImageDto(image.getId(), image.getName(), image.getContentType(), image.getWidth(),
                image.getHeight(), image.getLabels().stream()
                .sorted(Comparator.comparing(l -> l.getName().toLowerCase()))
                .map(l -> new LibraryImageDto.Label(l.getId(), l.getName()))
                .toList(), image.getCreatedAt());
    }

    private static String cleanName(String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty()) {
            throw Errors.badRequest("A name is needed");
        }
        return trimmed.length() > 100 ? trimmed.substring(0, 100) : trimmed;
    }

    private static String labelName(String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty() || trimmed.length() > MAX_LABEL_LENGTH) {
            throw Errors.badRequest("A label's name is 1 to " + MAX_LABEL_LENGTH + " characters");
        }
        return trimmed;
    }

    /** % and _ in a search mean themselves, not "anything". */
    private static String escapeLike(String text) {
        return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }

    /** The picture's width and height in pixels from its header; null when the JDK cannot read it (WebP). */
    static int[] dimensions(byte[] data) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(data))) {
            if (in == null) {
                return null;
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                return null;
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                return new int[]{reader.getWidth(0), reader.getHeight(0)};
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }
}
