package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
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
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageInputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.zip.ZipException;

/**
 * The campaigns' pictures (map backgrounds, tokens, objects, floors), kept in the database: every way of adding one
 * (an upload, a library image copied in, an import or an archive) checks it here and saves it with {@link #save},
 * and they are read, listed and renamed here.
 */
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

    private final EntityManager entityManager;

    public ImageService(StoredImageRepository images, GameMapRepository maps, GameSessionRepository sessions,
                        @Value("${rrpg.images.player-campaign-limit:1GB}") DataSize playerCampaignLimit,
                        EntityManager entityManager) {
        this.images = images;
        this.maps = maps;
        this.sessions = sessions;
        this.playerCampaignLimitBytes = playerCampaignLimit.toBytes();
        this.entityManager = entityManager;
    }

    /**
     * The widest and highest an image may be, in pixels: larger than a browser draws on the board (a WebGL texture is
     * at most 16384 pixels a side on most computers), and small enough that the server can make thumbnails of it.
     */
    public static final int MAX_SIDE = 16_384;

    /** A texture that comes with the app: the material and the version of its look. */
    private static final Pattern BUILTIN = Pattern.compile("[a-z][a-z-]{0,30}@[0-9]{1,4}");
    private static final String BUILTIN_FOLDER = "Floors";
    /** The longest name we keep; also the database column width. */
    static final int MAX_NAME_LENGTH = 100;
    /**
     * The largest image a player may upload: plenty for a token picture. The game master may upload up to the server's
     * multipart limit (100 MB), for map backgrounds.
     */
    public static final long MAX_PLAYER_UPLOAD_BYTES = 10L * 1024 * 1024;
    /** {@link #MAX_PLAYER_UPLOAD_BYTES} in whole megabytes, for messages. */
    static final long MAX_PLAYER_UPLOAD_MB = DataSize.ofBytes(MAX_PLAYER_UPLOAD_BYTES).toMegabytes();
    /** The longest folder path we keep; also the database column width. */
    private static final int MAX_FOLDER_LENGTH = 255;

    public UUID store(ParticipantPrincipal actor, UUID sessionId, MultipartFile file, ImageType type) {
        return store(actor, sessionId, file, type, null);
    }

    /** {@link #store}, as the campaign's picture of a floor texture that comes with the app ({@code builtin}). */
    private UUID store(ParticipantPrincipal actor, UUID sessionId, MultipartFile file, ImageType type,
                       String builtin) {
        // Players may upload too, so they can set a picture on their own token.
        Authorization.requireMember(actor, sessionId);
        Upload upload = actor.isGm() ? readImage(file, Long.MAX_VALUE, null)
                : readImage(file, MAX_PLAYER_UPLOAD_BYTES,
                "Players may upload images of up to " + MAX_PLAYER_UPLOAD_MB + " MB");
        String name = nameFromFilename(file.getOriginalFilename());
        if (!actor.isGm()) {
            requirePlayerRoom(sessionId, upload.data().length,
                    "The campaign's images are full; ask the game master to upload the picture");
        }
        StoredImage image = new StoredImage(sessionId, name, type, upload.contentType(), upload.data());
        if (builtin != null) {
            image.setBuiltin(builtin);
            image.setFolder(BUILTIN_FOLDER);
        }
        return save(image).getId();
    }

    /** An uploaded picture, read and checked: its bytes and what kind of picture they are. */
    record Upload(byte[] data, String contentType) {
    }

    /**
     * Reads an uploaded picture, refusing it when it is empty, larger than {@code maxBytes} (with the message
     * {@code tooLarge}), not a PNG, JPEG, GIF or WebP picture, or wider or higher than {@link #MAX_SIDE}.
     */
    static Upload readImage(MultipartFile file, long maxBytes, String tooLarge) {
        if (file == null || file.isEmpty()) {
            throw Errors.badRequest("Empty file");
        }
        if (file.getSize() > maxBytes) {
            throw Errors.badRequest(tooLarge);
        }
        byte[] data;
        try {
            data = file.getBytes();
        } catch (IOException e) {
            throw Errors.badRequest("Could not read upload");
        }
        return new Upload(data, pictureType(data, "Only PNG, JPEG, GIF and WebP images are supported", "The picture"));
    }

    /**
     * GM only: the campaign's picture of one of the textures for floors that come with the app ({@code builtin}, as
     * "planks@1"), which the GM's browser has made: the one the campaign has, or else this one.
     */
    public UUID storeBuiltin(ParticipantPrincipal actor, UUID sessionId, MultipartFile file, String builtin) {
        Authorization.requireGm(actor, sessionId);
        if (builtin == null || !isBuiltin(builtin)) {
            throw Errors.badRequest("Unknown floor texture");
        }
        // The campaign's turn: the same texture asked for twice at once is stored once.
        sessions.require(sessionId);
        return images.findIdOfBuiltin(sessionId, builtin)
                .orElseGet(() -> store(actor, sessionId, file, ImageType.FLOOR, builtin));
    }

    static boolean isBuiltin(String key) {
        return BUILTIN.matcher(key).matches();
    }

    /**
     * Adds every image in a ZIP archive to the campaign, keeping the archive's folders as the images' folders; the
     * caller has checked that the campaign is theirs to change.
     */
    public ImageImportResult importLibrary(UUID sessionId, InputStream in, ImageType type) {
        sessions.require(sessionId);
        List<ImageDto> stored = new ArrayList<>();
        int read;
        try {
            read = Zips.forEachFile(Zips.open(in), Zips.Limits.ARCHIVE, path -> !isHidden(path), (path, data) -> {
                String contentType = detectContentType(data);
                if (contentType == null || tooLarge(data)) {
                    return; // passed over, and counted as such
                }
                StoredImage image = new StoredImage(sessionId, nameFromFilename(path), type, contentType, data);
                image.setFolder(folder(path.substring(0, Math.max(0, path.lastIndexOf('/')))));
                stored.add(ImageDto.from(save(image)));
            });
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
        return new ImageImportResult(stored, read - stored.size());
    }

    /**
     * Refuses a player's picture of {@code bytes} that would take the campaign's images past what players may fill.
     * The transaction takes the campaign's turn (reading it, see {@code CampaignStore}) until it ends, so uploads at the
     * same time are counted one after the other rather than each against the same total.
     */
    void requirePlayerRoom(UUID sessionId, long bytes, String message) {
        sessions.require(sessionId);
        if (images.totalBytesBySessionId(sessionId) + bytes > playerCampaignLimitBytes) {
            throw Errors.badRequest(message);
        }
    }

    /**
     * Saves a picture the caller has read and checked, and lets go of it: an import of many pictures holds one at a
     * time in memory rather than all of them until it is done. The picture returned is no longer the transaction's, so
     * what is changed in it later is not saved.
     */
    StoredImage save(StoredImage image) {
        StoredImage saved = images.save(image);
        entityManager.flush();
        entityManager.detach(saved);
        return saved;
    }

    /**
     * What kind of picture the bytes are, as their content type, checked as every picture stored is: refused with the
     * message {@code notPicture} when they are no PNG, JPEG, GIF or WebP picture, and as {@link #requireSize} refuses
     * one too large, with {@code what} as its name.
     */
    static String pictureType(byte[] data, String notPicture, String what) {
        String contentType = detectContentType(data);
        if (contentType == null) {
            throw Errors.badRequest(notPicture);
        }
        requireSize(data, what);
        return contentType;
    }

    /**
     * Refuses a picture wider or higher than {@link #MAX_SIDE}, read from its header. A picture whose size cannot be read
     * (WebP, which the server never decodes, or a damaged file) is let through: the browser shows it or not.
     */
    static void requireSize(byte[] data, String what) {
        if (tooLarge(data)) {
            throw Errors.badRequest(what + " may be at most " + MAX_SIDE + " pixels wide and high");
        }
    }

    static boolean tooLarge(byte[] data) {
        int[] size = dimensions(data);
        return size != null && (size[0] > MAX_SIDE || size[1] > MAX_SIDE);
    }

    /** The width and height a picture's header gives, without decoding it; null when it cannot be read. */
    public static int[] dimensions(byte[] data) {
        try (ImageInputStream in = new MemoryCacheImageInputStream(new ByteArrayInputStream(data))) {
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

    /** macOS resource forks ({@code __MACOSX/}) and dot files such as {@code .DS_Store} are not part of a library. */
    static boolean isHidden(String path) {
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

    /** Every image of a campaign, newest first, for the admin page: the caller has checked who may see them. */
    @Transactional(readOnly = true)
    public List<ImageDto> list(UUID sessionId) {
        return images.describeNewestFirstBySessionId(sessionId);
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
        Authorization.requireGm(actor, sessionId);
        return images.describeBySessionIdAndType(sessionId, type);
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
        requireVisible(actor, sessionId, imageId);
        return images.findByIdAndSessionId(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /**
     * The content type of an image the actor may see, as {@link #get} checks it, without loading the picture: for
     * serving a small copy that is cached already.
     */
    @Transactional(readOnly = true)
    public String contentType(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        requireVisible(actor, sessionId, imageId);
        return images.contentTypeOf(imageId, sessionId).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** As {@link #contentType}, for the admin page: the caller has checked who may see it. */
    @Transactional(readOnly = true)
    public String contentTypeForAdmin(UUID sessionId, UUID imageId) {
        return images.contentTypeOf(imageId, sessionId).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    private void requireVisible(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        Authorization.requireMember(actor, sessionId);
        if (!actor.isGm()) {
            // The picture of a map the players have not been shown must not leak.
            List<GameMap> using = maps.findBySessionIdAndMapImageId(sessionId, imageId);
            if (!using.isEmpty() && using.stream().noneMatch(GameMap::isRevealed)) {
                throw Errors.notFound("Image not found");
            }
        }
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
