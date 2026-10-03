package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.StoredImage;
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

    public UUID store(ParticipantPrincipal actor, UUID sessionId, MultipartFile file) {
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
            return images.save(new StoredImage(sessionId, contentType, data)).getId();
        } catch (IOException e) {
            throw Errors.badRequest("Could not read upload");
        }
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
