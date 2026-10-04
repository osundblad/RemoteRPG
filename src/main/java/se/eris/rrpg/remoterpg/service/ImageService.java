package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

/** Stores map and token images. Kept behind this service so the backing store can be swapped (S3, disk). */
@Service
@Transactional
public class ImageService {

    private final StoredImageRepository images;
    private final GameMapRepository maps;

    public ImageService(StoredImageRepository images, GameMapRepository maps) {
        this.images = images;
        this.maps = maps;
    }

    /** The longest name we keep; also the database column width. */
    private static final int MAX_NAME_LENGTH = 100;

    public UUID store(ParticipantPrincipal actor, UUID sessionId, MultipartFile file, ImageType type) {
        // Players may upload too, so they can set a picture on their own token.
        Access.requireMember(actor, sessionId);
        if (file == null || file.isEmpty()) {
            throw Errors.badRequest("Empty file");
        }
        try {
            byte[] data = file.getBytes();
            String contentType = detectContentType(data);
            if (contentType == null) {
                throw Errors.badRequest("Only PNG, JPEG, GIF and WebP images are supported");
            }
            String name = nameFromFilename(file.getOriginalFilename());
            return images.save(new StoredImage(sessionId, name, type, contentType, data)).getId();
        } catch (IOException e) {
            throw Errors.badRequest("Could not read upload");
        }
    }

    /** Every image of a campaign, newest first. Available to game masters only. */
    @Transactional(readOnly = true)
    public List<ImageDto> list(ParticipantPrincipal actor, UUID sessionId) {
        Access.requireGm(actor);
        return images.findBySessionIdOrderByCreatedAtDesc(sessionId).stream().map(ImageDto::from).toList();
    }

    /** The bytes of any campaign's image, for the administration page. Available to game masters only. */
    @Transactional(readOnly = true)
    public StoredImage getForAdmin(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        Access.requireGm(actor);
        return images.findByIdAndSessionId(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** The actor's own campaign images of one type, newest first, for reuse (a map background or a token picture). */
    @Transactional(readOnly = true)
    public List<ImageDto> listByType(ParticipantPrincipal actor, UUID sessionId, ImageType type) {
        Access.requireGm(actor, sessionId);
        return images.findBySessionIdAndTypeOrderByCreatedAtDesc(sessionId, type).stream()
                .map(ImageDto::from)
                .toList();
    }

    /** The background images of the actor's own campaign, newest first, for reuse as a map background. */
    @Transactional(readOnly = true)
    public List<ImageDto> listBackgrounds(ParticipantPrincipal actor, UUID sessionId) {
        return listByType(actor, sessionId, ImageType.BACKGROUND);
    }

    /** Renames an image. Available to game masters only. */
    public ImageDto rename(ParticipantPrincipal actor, UUID sessionId, UUID imageId, String name) {
        Access.requireGm(actor);
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty()) {
            throw Errors.badRequest("The image name cannot be empty");
        }
        if (trimmed.length() > MAX_NAME_LENGTH) {
            throw Errors.badRequest("The image name is too long");
        }
        StoredImage image = images.findByIdAndSessionId(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("Image not found"));
        image.setName(trimmed);
        return ImageDto.from(image);
    }

    /** The filename without its extension, trimmed to the stored length; a blank or missing name becomes "image". */
    static String nameFromFilename(String filename) {
        if (filename == null || filename.isBlank()) {
            return "image";
        }
        String base = filename.substring(filename.lastIndexOf('/') + 1);
        base = base.substring(base.lastIndexOf('\\') + 1);
        int dot = base.lastIndexOf('.');
        if (dot > 0) {
            base = base.substring(0, dot);
        }
        base = base.trim();
        if (base.isEmpty()) {
            return "image";
        }
        return base.length() > MAX_NAME_LENGTH ? base.substring(0, MAX_NAME_LENGTH) : base;
    }

    @Transactional(readOnly = true)
    public StoredImage get(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        Access.requireMember(actor, sessionId);
        StoredImage image = images.findByIdAndSessionId(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("Image not found"));
        if (!actor.isGm()) {
            // The picture of a map the players have not been shown must not leak.
            List<GameMap> using = maps.findBySessionIdAndMapImageId(sessionId, imageId);
            if (!using.isEmpty() && using.stream().noneMatch(GameMap::isRevealed)) {
                throw Errors.notFound("Image not found");
            }
        }
        return image;
    }

    /** Trusts the file contents rather than the client supplied content type. */
    static String detectContentType(byte[] d) {
        if (d.length >= 8 && (d[0] & 0xFF) == 0x89 && d[1] == 'P' && d[2] == 'N' && d[3] == 'G') {
            return "image/png";
        }
        if (d.length >= 3 && (d[0] & 0xFF) == 0xFF && (d[1] & 0xFF) == 0xD8 && (d[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (d.length >= 6 && d[0] == 'G' && d[1] == 'I' && d[2] == 'F' && d[3] == '8') {
            return "image/gif";
        }
        if (d.length >= 12 && d[0] == 'R' && d[1] == 'I' && d[2] == 'F' && d[3] == 'F'
                && d[8] == 'W' && d[9] == 'E' && d[10] == 'B' && d[11] == 'P') {
            return "image/webp";
        }
        return null;
    }
}
