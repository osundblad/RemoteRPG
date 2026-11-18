package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.unit.DataSize;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageImportResult;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/** Stores map and token images. Kept behind this service so the backing store can be swapped (S3, disk). */
@Service
@Transactional
public class ImageService {

    private final StoredImageRepository images;
    private final GameMapRepository maps;
    private final GameSessionRepository sessions;
    /**
     * Players may upload only while the campaign's images take up less than this, so a player cannot fill the
     * database. The game master is never stopped by it.
     */
    private final long playerCampaignLimitBytes;

    public ImageService(StoredImageRepository images, GameMapRepository maps, GameSessionRepository sessions,
                        @Value("${rrpg.images.player-campaign-limit:1GB}") DataSize playerCampaignLimit) {
        this.images = images;
        this.maps = maps;
        this.sessions = sessions;
        this.playerCampaignLimitBytes = playerCampaignLimit.toBytes();
    }

    /** The longest name we keep; also the database column width. */
    private static final int MAX_NAME_LENGTH = 100;
    /**
     * The largest image a player may upload: plenty for a token picture. The game master may upload up to the server's
     * multipart limit (100 MB), for map backgrounds.
     */
    public static final long MAX_PLAYER_UPLOAD_BYTES = 10L * 1024 * 1024;
    /** The longest folder path we keep; also the database column width. */
    private static final int MAX_FOLDER_LENGTH = 255;

    public UUID store(ParticipantPrincipal actor, UUID sessionId, MultipartFile file, ImageType type) {
        // Players may upload too, so they can set a picture on their own token.
        Access.requireMember(actor, sessionId);
        if (file == null || file.isEmpty()) {
            throw Errors.badRequest("Empty file");
        }
        if (!actor.isGm() && file.getSize() > MAX_PLAYER_UPLOAD_BYTES) {
            throw Errors.badRequest("Players may upload images of up to 10 MB");
        }
        if (!actor.isGm() && images.totalBytesBySessionId(sessionId) + file.getSize() > playerCampaignLimitBytes) {
            throw Errors.badRequest("The campaign's images are full; ask the game master to upload the picture");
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

    /**
     * Stores every image in a ZIP archive as an image of the given type. Each image is named after its file and put
     * in the folder it has inside the archive. Files that are not PNG, JPEG, GIF or WebP images are skipped and
     * counted. Available to game masters only.
     */
    public ImageImportResult importLibrary(ParticipantPrincipal actor, UUID sessionId, InputStream in, ImageType type) {
        Access.requireGm(actor);
        return importLibrary(sessionId, in, type);
    }

    /** {@link #importLibrary(ParticipantPrincipal, UUID, InputStream, ImageType)} for a caller who has checked. */
    public ImageImportResult importLibrary(UUID sessionId, InputStream in, ImageType type) {
        if (!sessions.existsById(sessionId)) {
            throw Errors.notFound("Session not found");
        }
        List<ImageDto> stored = new ArrayList<>();
        int skipped = 0;
        int files = 0;
        long total = 0;
        try {
            ZipInputStream zip = new ZipInputStream(in);
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                String path = entry.getName().replace('\\', '/');
                if (entry.isDirectory() || isHidden(path)) {
                    continue;
                }
                if (++files > ArchiveService.MAX_FILES) {
                    throw Errors.badRequest("The archive has more than " + ArchiveService.MAX_FILES + " files");
                }
                byte[] data = ArchiveService.readAtMost(zip, ArchiveService.MAX_IMAGE_BYTES, path);
                total += data.length;
                if (total > ArchiveService.MAX_TOTAL_BYTES) {
                    throw Errors.badRequest("The archive is too large when unpacked");
                }
                String contentType = detectContentType(data);
                if (contentType == null) {
                    skipped++;
                    continue;
                }
                StoredImage image = new StoredImage(sessionId, nameFromFilename(path), type, contentType, data);
                image.setFolder(folder(path.substring(0, Math.max(0, path.lastIndexOf('/')))));
                stored.add(ImageDto.from(images.save(image)));
            }
        } catch (ZipException e) {
            throw Errors.badRequest("The file is not a valid ZIP archive");
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("The archive has file names that are not UTF-8");
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        }
        if (stored.isEmpty()) {
            throw Errors.badRequest("The archive holds no PNG, JPEG, GIF or WebP images");
        }
        return new ImageImportResult(stored, skipped);
    }

    /** macOS resource forks ({@code __MACOSX/}) and dot files such as {@code .DS_Store} are not part of a library. */
    private static boolean isHidden(String path) {
        return Arrays.stream(path.split("/")).anyMatch(part -> part.startsWith(".") || part.equals("__MACOSX"));
    }

    /** A folder path with forward slashes and no blank, "." or ".." parts, trimmed to the stored length. */
    static String folder(String path) {
        if (path == null) {
            return "";
        }
        String folder = Arrays.stream(path.replace('\\', '/').split("/"))
                .map(String::strip)
                .filter(part -> !part.isEmpty() && !part.equals(".") && !part.equals(".."))
                .collect(Collectors.joining("/"));
        if (folder.length() > MAX_FOLDER_LENGTH) {
            folder = folder.substring(0, MAX_FOLDER_LENGTH).replaceAll("[/\\s]+$", "");
        }
        return folder;
    }

    /** Every image of a campaign, newest first. Available to game masters only. */
    @Transactional(readOnly = true)
    public List<ImageDto> list(ParticipantPrincipal actor, UUID sessionId) {
        Access.requireGm(actor);
        return list(sessionId);
    }

    /** Every image of a campaign, newest first, for the admin page: the caller has checked who may see them. */
    @Transactional(readOnly = true)
    public List<ImageDto> list(UUID sessionId) {
        return images.findBySessionIdOrderByCreatedAtDesc(sessionId).stream().map(ImageDto::from).toList();
    }

    /** The bytes of any campaign's image, for the administration page. Available to game masters only. */
    @Transactional(readOnly = true)
    public StoredImage getForAdmin(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        Access.requireGm(actor);
        return getForAdmin(sessionId, imageId);
    }

    /** The bytes of any campaign's image, for the admin page: the caller has checked who may see them. */
    @Transactional(readOnly = true)
    public StoredImage getForAdmin(UUID sessionId, UUID imageId) {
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
        return rename(sessionId, imageId, name);
    }

    /** Renames an image, for the admin page: the caller has checked who may. */
    public ImageDto rename(UUID sessionId, UUID imageId, String name) {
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
