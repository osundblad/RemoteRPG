package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.unit.DataSize;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageImportResult;
import se.eris.rrpg.remoterpg.dto.ImagesDeleted;
import se.eris.rrpg.remoterpg.dto.PictureUse;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.io.IOException;
import java.io.InputStream;
import java.text.BreakIterator;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiFunction;
import java.util.function.LongConsumer;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.zip.ZipException;

/**
 * The campaigns' pictures (map backgrounds, tokens, objects, floors), kept in the database: every way of adding one
 * (an upload, a library image copied in, an import or an archive) checks it here and saves it with {@link #save},
 * and they are read, listed, renamed, deleted and merged here. A campaign keeps the same bytes once ({@link ImageData}),
 * however many of its pictures show them, and lets go of them with the last of those pictures.
 */
@Service
@Transactional
public class ImageService {

    private final StoredImageRepository images;
    private final KnownPictures known;
    private final ImageDataRepository imageData;
    private final ImageReferences references;
    /** What players got for what they brought, which they get again. */
    private final PicturesGiven given;
    private final FogService fog;
    private final UndoStash undo;
    private final PlayState state;
    private final GameMapRepository maps;
    private final GameSessionRepository sessions;
    /**
     * Players may upload only while the campaign's images take up less than this, so a player cannot fill the
     * database. The game master is never stopped by it.
     */
    private final long playerCampaignLimitBytes;

    private final EntityManager entityManager;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public ImageService(StoredImageRepository images, ImageDataRepository imageData, ImageReferences references,
                        UndoStash undo, PlayState state, GameMapRepository maps, GameSessionRepository sessions,
                        @Value("${rrpg.images.player-campaign-limit:1GB}") DataSize playerCampaignLimit,
                        EntityManager entityManager, KnownPictures known, Limits limits, PicturesGiven given,
                        FogService fog) {
        this.fog = fog;
        this.given = given;
        this.limits = limits;
        this.known = known;
        this.images = images;
        this.imageData = imageData;
        this.references = references;
        this.undo = undo;
        this.state = state;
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
    /**
     * The widest and highest a GIF or an animated picture may be, in pixels: a browser draws all of it for each frame,
     * and is left with no time for the board when it is much larger.
     */
    public static final int MAX_ANIMATED_SIDE = 4_096;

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
    /** The longest folder path we keep; also the database column width. */
    private static final int MAX_FOLDER_LENGTH = 255;

    /**
     * The order in which pictures of a merge (or a save) are kept: one of the app's own textures first (found by
     * which it is), then the oldest.
     */
    private static final Comparator<StoredImage> KEPT_FIRST = Comparator
            .comparing((StoredImage i) -> i.getBuiltin() == null)
            .thenComparing(StoredImage::getCreatedAt)
            .thenComparing(StoredImage::getId);

    /**
     * Stores an uploaded picture in the campaign. The same bytes under the same name, as the same type, are the
     * picture the campaign has already; under another name, a picture of its own that shares the bytes stored. What a
     * player uploads is for a token, any other {@code type} refused rather than stored as another than asked for, and
     * one the campaign has only when they know that it has it.
     */
    public UUID store(ParticipantPrincipal actor, UUID sessionId, MultipartFile file, ImageType type) {
        return store(actor, sessionId, file, type, null);
    }

    /** {@link #store}, as the campaign's picture of a floor texture that comes with the app ({@code builtin}). */
    private UUID store(ParticipantPrincipal actor, UUID sessionId, MultipartFile file, ImageType type,
                       @Nullable String builtin) {
        // Players may upload too, so they can set a picture on their own token.
        Authorization.requireMember(actor, sessionId);
        if (!actor.isGm() && type != ImageType.TOKEN) {
            throw Errors.forbidden("Players may only upload pictures for tokens");
        }
        Upload upload = actor.isGm() ? readImage(file, _ -> { })
                : readImage(file, size -> limits.requirePictureSize(Limit.PLAYER_PICTURE_BYTES, size));
        String name = shortened(nameFromFilename(file.getOriginalFilename()), limits.of(Limit.PICTURE_NAME_LENGTH));
        if (!actor.isGm()) {
            requirePlayerRoom(sessionId, upload.data().length,
                    "The campaign's images are full; ask the game master to upload the picture");
        }
        StoredImage image = new StoredImage(sessionId, name, type, upload.contentType());
        if (builtin != null) {
            image.setBuiltin(builtin);
            image.setFolder(BUILTIN_FOLDER);
        }
        return saveFor(actor, image, upload.data()).getId();
    }

    /**
     * {@link #save} for who uses the picture. A player gets one the campaign has only when they know that it has it
     * ({@link #known}), else one of their own.
     */
    StoredImage saveFor(ParticipantPrincipal actor, StoredImage image, byte[] data) {
        if (actor.isGm()) {
            return save(image, data);
        }
        Set<UUID> known = known(actor, image.getSessionId());
        StoredImage saved = save(image, data, (sessionId, dataId) -> known.isEmpty() ? List.of()
                : images.findBySessionIdAndDataIdAndNameAndTypeAndFloorAndIdIn(sessionId, dataId, image.getName(),
                StoredImage.storedAs(image.getType()), image.getType() == ImageType.FLOOR, known).stream()
                .filter(other -> references.isForTokens(sessionId, other.getId())).toList());
        given.add(actor.participantId(), saved.getId());
        return saved;
    }

    /**
     * {@link #save} of a sample picture. A player is never refused one for lack of room, so that they get the one the
     * campaign has rather than one more, unless it lies under a map, which is none for a token.
     */
    StoredImage saveSampleFor(ParticipantPrincipal actor, StoredImage image, byte[] data) {
        return save(image, data, (sessionId, dataId) -> same(image, dataId).stream()
                .filter(other -> actor.isGm() || !references.isUnderAMap(sessionId, other.getId())).toList());
    }

    /** The pictures a player knows the campaign has: they got them, or a PC they see has them. */
    private Set<UUID> known(ParticipantPrincipal player, UUID sessionId) {
        Set<UUID> known = new HashSet<>(references.ofShownPcs(sessionId));
        known.addAll(given.to(player.participantId()));
        return known;
    }

    /** An uploaded picture, read and checked: its bytes and what kind of picture they are. */
    record Upload(byte[] data, String contentType) {
    }

    /**
     * Reads an uploaded picture, refusing it when it is empty, of more bytes than {@code checkBytes} lets through
     * (which throws), not a PNG, JPEG, GIF or WebP picture, or one {@link #requireSize} refuses. What the file holds
     * besides its picture is left out ({@link PictureOnly}).
     */
    static @NonNull Upload readImage(MultipartFile file, LongConsumer checkBytes) {
        if (file == null || file.isEmpty()) {
            throw Errors.badRequest("Empty file");
        }
        checkBytes.accept(file.getSize());
        byte[] data;
        try {
            data = file.getBytes();
        } catch (IOException e) {
            throw Errors.badRequest("Could not read upload");
        }
        byte[] picture = PictureOnly.of(data);
        return new Upload(picture,
                pictureType(picture, "Only PNG, JPEG, GIF and WebP images are supported", "The picture"));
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
     * caller has checked that the campaign is theirs to change. One the campaign has already (the same bytes and name,
     * as {@link #save} finds it) is counted as such, not added again.
     */
    public @NonNull ImageImportResult importLibrary(UUID sessionId, InputStream in, ImageType type) {
        sessions.require(sessionId);
        List<ImageDto> stored = new ArrayList<>();
        int[] existing = {0};
        int read;
        try {
            read = Zips.forEachFile(Zips.open(in), Zips.Limits.ARCHIVE, path -> !isHidden(path), (path, file) -> {
                byte[] data = PictureOnly.of(file);
                String contentType = detectContentType(data);
                if (contentType == null || refusal(data) != null) {
                    return; // passed over, and counted as such
                }
                StoredImage image = new StoredImage(sessionId, nameFromFilename(path), type, contentType);
                image.setFolder(folder(path.substring(0, Math.max(0, path.lastIndexOf('/')))));
                StoredImage saved = save(image, data);
                if (saved.getId().equals(image.getId())) {
                    stored.add(ImageDto.from(saved, data.length));
                } else {
                    existing[0]++;
                }
            });
        } catch (ZipException e) {
            throw Errors.badRequest("The file is not a valid ZIP archive");
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest("The archive has file names that are not UTF-8");
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        }
        if (stored.isEmpty() && existing[0] == 0) {
            throw Errors.badRequest("The archive holds no PNG, JPEG, GIF or WebP images, or none that can be used");
        }
        return new ImageImportResult(stored, read - stored.size() - existing[0], existing[0]);
    }

    /**
     * Refuses a player's picture of so many bytes when it would take the campaign's images past what players may fill,
     * also one the campaign has already: that it has is not for them to know. Each picture counts whole here, also one
     * whose bytes are stored once with another's. The transaction takes the campaign's turn
     * (reading it, see {@code CampaignStore}) until it ends, so uploads at the same time are counted one after the
     * other rather than each against the same total.
     */
    void requirePlayerRoom(UUID sessionId, int bytes, String message) {
        sessions.require(sessionId);
        if (imageData.sizeOfEachPicture(sessionId) + bytes > playerCampaignLimitBytes) {
            throw Errors.badRequest(message);
        }
    }

    /**
     * Saves a picture the caller has read and checked, showing {@code data}, and lets go of it: an import of many
     * pictures holds one at a time in memory rather than all of them until it is done. The campaign keeps the same
     * bytes once: when it has them, the picture shows those. When it has a picture of them already, with the same
     * name, as the same type (and the same of the app's own textures, or none), that picture is returned instead, as
     * a picture of a library image if the new one was and it was not. So a caller tells a new picture from one found
     * by the id. The picture returned is no longer the transaction's, so what is changed in it later is not saved.
     * Every picture of a campaign is stored here, without what else its file holds
     * ({@link PictureOnly}): whoever sees the picture could read that, and a browser may show a second picture too,
     * whatever its size, or fail at it. What is left is checked once more, since that is what browsers get.
     */
    StoredImage save(StoredImage image, byte[] file) {
        return save(image, file, (_, dataId) -> same(image, dataId));
    }

    /** The campaign's pictures of these bytes with the name and the type of {@code image}. */
    private List<StoredImage> same(StoredImage image, UUID dataId) {
        return images.findBySessionIdAndDataIdAndNameAndTypeAndFloor(image.getSessionId(), dataId, image.getName(),
                StoredImage.storedAs(image.getType()), image.getType() == ImageType.FLOOR);
    }

    /**
     * {@link #save(StoredImage, byte[])}, returning a picture the campaign has only when it is one of {@code those}, which
     * are asked for by the campaign and its bytes.
     */
    private StoredImage save(StoredImage image, byte[] file, BiFunction<UUID, UUID, List<StoredImage>> those) {
        byte[] data = PictureOnly.of(file);
        requireSize(data, "The picture");
        UUID sessionId = image.getSessionId();
        // The campaign's turn: the same bytes stored twice at once are stored once (the unique key holds it too).
        sessions.require(sessionId);
        byte[] sha256 = ImageData.sha256(data);
        UUID dataId = imageData.findIdBySessionIdAndSha256(sessionId, sha256).orElse(null);
        if (dataId == null) {
            ImageData stored = imageData.save(new ImageData(sessionId, data, sha256));
            dataId = stored.getId();
            entityManager.flush();
            entityManager.detach(stored);
        } else {
            StoredImage same = those.apply(sessionId, dataId).stream()
                    .filter(other -> samePicture(other, image))
                    .min(KEPT_FIRST)
                    .orElse(null);
            if (same != null) {
                if (same.getLibraryImageId() == null) {
                    same.setLibraryImageId(image.getLibraryImageId());
                }
                entityManager.flush();
                entityManager.detach(same);
                return same;
            }
        }
        image.setDataId(dataId);
        StoredImage saved = images.save(image);
        entityManager.flush();
        entityManager.detach(saved);
        return saved;
    }

    /** Whether two pictures of the same bytes are the same picture: the same name, type, and texture of the app's. */
    private static boolean samePicture(StoredImage a, StoredImage b) {
        return a.getName().equals(b.getName()) && a.getType() == b.getType()
                && Objects.equals(a.getBuiltin(), b.getBuiltin());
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
     * Refuses a picture wider or higher than {@link #MAX_SIDE}, or a GIF or an animated one than
     * {@link #MAX_ANIMATED_SIDE}, one whose size is not clear from its bytes ({@link PictureHeader}): a browser
     * may show it, and larger than that; and a JPEG of more than {@link #MAX_PASSES}.
     */
    static void requireSize(byte[] data, String what) {
        String refusal = refusal(data);
        if (refusal != null) {
            throw Errors.badRequest(what + refusal);
        }
    }

    /** The most passes a JPEG's data may take, several times what programs write: each takes time to show. */
    static final int MAX_PASSES = 100;

    /** Why {@link #requireSize} refuses the picture, as what follows its name; null when it does not. */
    static @Nullable String refusal(byte[] data) {
        PictureHeader.Size size = PictureHeader.read(data);
        if (size == null || JpegParts.passes(data) > MAX_PASSES) {
            return " cannot be read; save it again in a picture program and use that file";
        }
        if (size.redrawn() && !size.isWithin(MAX_ANIMATED_SIDE)) {
            return " may be at most " + MAX_ANIMATED_SIDE + " pixels wide and high, as a GIF or an animated picture";
        }
        return size.isWithin(MAX_SIDE) ? null : " may be at most " + MAX_SIDE + " pixels wide and high";
    }

    /**
     * The width and height a picture's header gives, without decoding it (WebP's read by {@link WebpHeader}, as Java
     * has no reader for it); null when it cannot be read.
     */
    public static int @Nullable [] dimensions(byte[] data) {
        try {
            int[] size = ImageReaders.read(data, reader -> new int[]{reader.getWidth(0), reader.getHeight(0)});
            return size != null ? size : WebpHeader.dimensions(data);
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    /** macOS resource forks ({@code __MACOSX/}) and dot files such as {@code .DS_Store} are not part of a library. */
    static boolean isHidden(String path) {
        return Arrays.stream(path.split("/")).anyMatch(part -> part.startsWith(".") || part.equals("__MACOSX"));
    }

    /**
     * A folder path with forward slashes and named parts only (no blank, "." or ".." part), at most the stored length.
     * The part that does not fit is cut, never inside a character as it is seen (an emoji, a flag, a letter with its
     * accent), and left out when what is left of it names nothing. Every part loses NUL, which the database cannot
     * store, and the blanks and control characters at its ends.
     */
    static @NonNull String folder(@Nullable String path) {
        if (path == null) {
            return "";
        }
        StringBuilder folder = new StringBuilder();
        for (String part : path.replace('\\', '/').split("/")) {
            String name = trimmed(part);
            if (!isNamed(name)) {
                continue;
            }
            int room = MAX_FOLDER_LENGTH - folder.length() - (folder.isEmpty() ? 0 : 1);
            boolean fits = name.length() <= room;
            if (!fits) {
                name = trimmed(cut(name, room));
            }
            if (isNamed(name)) {
                folder.append(folder.isEmpty() ? "" : "/").append(name);
            }
            if (!fits) {
                break;
            }
        }
        return folder.toString();
    }

    /** Whether a part of a folder names something: it is not blank, "." or "..". */
    private static boolean isNamed(String part) {
        return !part.isEmpty() && !part.equals(".") && !part.equals("..");
    }

    /**
     * The first {@code length} characters of {@code text}, which is longer, or fewer, so that the cut falls between
     * characters as they are seen: never inside an emoji, a flag or a letter with its accent.
     */
    private static @NonNull String cut(String text, int length) {
        if (length <= 0) {
            return "";
        }
        // Whether the cut may fall at length depends on what comes before it and on the one character after it, which
        // takes two chars when it lies outside the Basic Multilingual Plane (most emoji, the halves of a flag).
        BreakIterator characters = BreakIterator.getCharacterInstance(Locale.ROOT);
        characters.setText(text.substring(0, Math.min(text.length(), length + 2)));
        return text.substring(0, characters.isBoundary(length) ? length : characters.preceding(length));
    }

    /** Every image of a campaign, newest first, for the admin page: the caller has checked who may see them. */
    @Transactional(readOnly = true)
    public List<ImageDto> list(UUID sessionId) {
        return images.describeNewestFirstBySessionId(sessionId);
    }

    /** The bytes of any campaign's image, for the admin page: the caller has checked who may see them. */
    @Transactional(readOnly = true)
    public byte @NonNull [] bytesForAdmin(UUID sessionId, UUID imageId) {
        return imageData.bytesOf(imageId, sessionId).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** The actor's own campaign images of one type, newest first, for reuse (a map background or a token picture). */
    @Transactional(readOnly = true)
    public List<ImageDto> listByType(ParticipantPrincipal actor, UUID sessionId, ImageType type) {
        Authorization.requireGm(actor, sessionId);
        return images.describeBySessionIdAndType(sessionId, type);
    }

    /** Renames an image, for the admin page: the caller has checked who may. */
    public ImageDto rename(UUID sessionId, UUID imageId, @Nullable String name) {
        String named = name == null ? "" : trimmed(name);
        if (named.isEmpty()) {
            throw Errors.badRequest("The image name cannot be empty");
        }
        if (named.length() > MAX_NAME_LENGTH) {
            throw Errors.badRequest("The image name is too long");
        }
        StoredImage image = images.findByIdAndSessionId(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("Image not found"));
        limits.requireLength(Limit.PICTURE_NAME_LENGTH, "Image name", named, image.getName());
        image.setName(named);
        return ImageDto.from(image, imageData.sizeOf(image.getDataId()));
    }

    /**
     * Deletes a picture of the campaign, for the admin page (the caller has checked who may): not while anything of
     * the campaign shows it, nor one of the textures that come with the app. Its bytes go with it unless another
     * picture shows them.
     */
    public void delete(UUID sessionId, UUID imageId) {
        sessions.require(sessionId);
        StoredImage image = images.findByIdAndSessionId(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("Image not found"));
        deleteUnused(image);
    }

    /**
     * Deletes a picture nothing of its campaign shows any longer ({@link ImageReferences#uses}), refusing one of the
     * app's own textures and one that is used. Its bytes go too when no other picture shows them. Background designs
     * that made it last no longer know their picture, and things deleted lately that showed it come back without it
     * when undone (deleted floors with it cannot come back), once the deletion is saved.
     */
    void deleteUnused(StoredImage image) {
        if (image.getBuiltin() != null) {
            throw Errors.badRequest("The textures that come with the app cannot be deleted");
        }
        UUID sessionId = image.getSessionId();
        UUID imageId = image.getId();
        ImageReferences.Uses uses = references.uses(sessionId, imageId);
        if (uses.any()) {
            throw Errors.conflict(uses.message());
        }
        remove(image);
    }

    /**
     * Deletes those of the campaign's pictures that nothing of it shows, for the Pictures page (the caller has checked
     * who may), as {@link #delete} does one; keeps the others, those something shows by now and the textures that come
     * with the app, rather than refusing them all. A picture the campaign does not have counts as deleted.
     */
    public @NonNull ImagesDeleted deleteAllUnused(UUID sessionId, Collection<UUID> imageIds) {
        sessions.require(sessionId);
        Set<UUID> used = references.all(sessionId).keySet();
        List<UUID> deleted = new ArrayList<>();
        List<UUID> kept = new ArrayList<>();
        for (UUID imageId : new LinkedHashSet<>(imageIds)) {
            StoredImage image = images.findByIdAndSessionId(imageId, sessionId).orElse(null);
            if (image != null && (image.getBuiltin() != null || used.contains(imageId))) {
                kept.add(imageId);
                continue;
            }
            if (image != null) {
                remove(image);
            }
            deleted.add(imageId);
        }
        return new ImagesDeleted(deleted, kept);
    }

    /**
     * Deletes a picture nothing shows, and its bytes when no other picture shows them; background designs that made it
     * last let go of it, and things deleted lately that showed it come back without it, once the deletion is saved.
     */
    private void remove(StoredImage image) {
        UUID sessionId = image.getSessionId();
        UUID imageId = image.getId();
        state.writeAtCommit(sessionId); // what showed it until just now may still wait to be written
        references.release(sessionId, imageId);
        images.delete(image);
        entityManager.flush(); // the picture gone first, so its bytes are seen as unused
        imageData.deleteIfUnused(image.getDataId());
        // While the campaign's turn is still held, so no undo puts such a thing back in between.
        state.afterCommit(() -> {
            undo.forgetImage(sessionId, imageId);
            known.deleted(sessionId);
        });
    }

    /** How many pictures a merge of duplicates took away, and what to tell the campaign's viewers. */
    public record MergedImages(int merged, List<BoardEvent> events) {
    }

    /**
     * Merges the campaign's pictures that are the same picture twice or more, for the admin page (the caller has
     * checked who may): the same bytes, under the same name, as the same type. Of each such set the one kept is one of
     * the app's own textures, or else the oldest; everything that showed the others (and things deleted lately that
     * did, when undone) shows it from then on, and the others go. Their bytes stay, as the one kept shows them.
     */
    public @NonNull MergedImages mergeDuplicates(UUID sessionId) {
        sessions.require(sessionId);
        Map<UUID, UUID> replaced = new HashMap<>();
        List<StoredImage> merged = new ArrayList<>();
        Map<List<Object>, List<StoredImage>> sets = images.findBySessionId(sessionId).stream()
                .collect(Collectors.groupingBy(i -> List.of(i.getDataId(), i.getName(), i.getType())));
        for (List<StoredImage> set : sets.values()) {
            StoredImage kept = set.stream().min(KEPT_FIRST).orElseThrow();
            for (StoredImage other : set) {
                if (other != kept) {
                    replaced.put(other.getId(), kept.getId());
                    if (kept.getLibraryImageId() == null) {
                        kept.setLibraryImageId(other.getLibraryImageId());
                    }
                    merged.add(other);
                }
            }
        }
        if (merged.isEmpty()) {
            return new MergedImages(0, List.of());
        }
        state.writeAtCommit(sessionId); // so that the database never has a thing whose picture is gone
        List<BoardEvent> events = replacePictures(sessionId, replaced);
        images.deleteAll(merged);
        state.afterCommit(() -> known.deleted(sessionId));
        return new MergedImages(merged.size(), events);
    }

    /**
     * Points everything that shows a picture {@code replaced} maps, and things deleted lately that did, at the one it
     * maps it to. What explored land shows is the same as before for the undo of a map's picture, which would start
     * the fog over for anything else that is changed there. No player gets the ones replaced until memory has all of it:
     * else one that lay under a hidden map alone would be nobody's for a moment.
     */
    private List<BoardEvent> replacePictures(UUID sessionId, Map<UUID, UUID> replaced) {
        changing(replaced.keySet());
        Set<UUID> boards = undo.mapsOfBoards(sessionId);
        Map<UUID, String> before = fog.shownOnExploredLand(sessionId, boards);
        List<BoardEvent> events = references.replace(sessionId, replaced);
        Map<String, String> shownNow = new HashMap<>();
        fog.shownOnExploredLand(sessionId, boards).forEach((mapId, shown) -> shownNow.put(before.get(mapId), shown));
        state.afterCommit(() -> undo.replaceImages(sessionId, replaced, shownNow));
        return events;
    }

    /** What a picture's name ends with once a smaller one has its place. */
    private static final String ORIGINAL = " (original)";
    private static final String MOVES = "A picture that moves stays as it is, and takes no other's place";
    /** How much of a picture is read for its size, the second only when that is not in the first. */
    private static final int[] HEADER_LENGTHS = {ImageDimensions.START_LENGTH, 4 * 1024 * 1024};
    /** What shows a picture as a token does, no larger than one. */
    private static final Set<PictureUse.Kind> OF_TOKENS =
            EnumSet.of(PictureUse.Kind.TOKEN, PictureUse.Kind.CREATURE, PictureUse.Kind.PARTY);

    /** The smaller picture and the original, and what to tell the campaign's viewers. */
    public record MadeSmaller(UUID imageId, UUID originalId, List<BoardEvent> events) {
    }

    /**
     * Puts {@code file}, the picture in a smaller file, in the picture's place, for the Pictures page (the caller has
     * checked who may): everything that showed the picture shows the smaller one, which has its name, folder, type and
     * library image, and is a picture of its own also when the campaign has the same one, so that the way back touches
     * no other. The original stays, renamed, until somebody deletes it, as a background when a map had it, so that it
     * stays the GMs' ({@link ImageReferences#hiddenFrom}). Refused unless the file is smaller, for an original nothing
     * shows, and when the file has other pixels than the picture: only one that nothing but tokens show may have fewer,
     * as what was lined up with a map's would no longer be, and a handout may be read.
     */
    public @NonNull MadeSmaller makeSmaller(UUID sessionId, UUID imageId, MultipartFile file) {
        Upload upload = readImage(file, _ -> { });
        sessions.require(sessionId);
        state.writeAtCommit(sessionId); // so that the database never has a thing whose picture is gone
        StoredImage original = images.findByIdAndSessionId(imageId, sessionId)
                .orElseThrow(() -> Errors.notFound("Image not found"));
        if (original.getBuiltin() != null) {
            throw Errors.badRequest("The textures that come with the app stay as they are");
        }
        List<PictureUse> uses = references.all(sessionId).getOrDefault(imageId, List.of());
        if (uses.isEmpty() && original.getName().endsWith(ORIGINAL)) {
            throw Errors.conflict("The picture has been made smaller already");
        }
        if (upload.data().length >= imageData.sizeOf(original.getDataId())) {
            throw Errors.badRequest("The new file is no smaller than the picture's");
        }
        requirePixels(shown(original, uses), sizeOfStored(original), PictureHeader.read(upload.data()));
        StoredImage smaller = new StoredImage(sessionId, original.getName(), original.getType(), upload.contentType());
        smaller.setFolder(original.getFolder());
        smaller.setLibraryImageId(original.getLibraryImageId());
        UUID smallerId = save(smaller, upload.data(), (_, _) -> List.of()).getId();
        original.setName(nameOfOriginal(original.getName()));
        if (references.isUnderAMap(sessionId, imageId) && original.getType() != ImageType.FLOOR) {
            changeType(original, ImageType.BACKGROUND);
        }
        original.setLibraryImageId(null); // chosen from the library again, the picture is the smaller one
        return new MadeSmaller(smallerId, imageId, replacePictures(sessionId, Map.of(imageId, smallerId)));
    }

    /**
     * Takes back {@link #makeSmaller}: what shows the smaller picture shows the original, which gets its name back, and
     * the smaller one goes. Refused for two pictures that are not such a pair.
     */
    public @NonNull List<BoardEvent> putOriginalBack(UUID sessionId, UUID originalId, UUID smallerId) {
        sessions.require(sessionId);
        state.writeAtCommit(sessionId); // so that the database never has a thing whose picture is gone
        StoredImage original = images.findByIdAndSessionId(originalId, sessionId)
                .orElseThrow(() -> Errors.notFound("The original is no longer there"));
        StoredImage smaller = images.findByIdAndSessionId(smallerId, sessionId)
                .orElseThrow(() -> Errors.notFound("The smaller picture is no longer there"));
        boolean sameType = original.getType() == smaller.getType() || original.getType() == ImageType.BACKGROUND;
        boolean larger = imageData.sizeOf(original.getDataId()) > imageData.sizeOf(smaller.getDataId());
        if (!larger || !sameType || original.getBuiltin() != null || smaller.getBuiltin() != null
                || !original.getName().equals(nameOfOriginal(smaller.getName()))) {
            throw Errors.conflict("The pictures have been changed since");
        }
        Fewer fewer = Fewer.of(sizeOfStored(original), sizeOfStored(smaller));
        if (fewer == null || !fewer.sameShape()) {
            throw Errors.conflict("The pictures have been changed since");
        }
        List<PictureUse> uses = references.all(sessionId).getOrDefault(smallerId, List.of());
        if (!fewer.none() && shown(smaller, uses) != Shown.BY_TOKENS) {
            throw Errors.conflict("Something else than a token shows the smaller picture since, or did lately");
        }
        original.setName(smaller.getName());
        changeType(original, smaller.getType());
        original.setLibraryImageId(smaller.getLibraryImageId());
        List<BoardEvent> events = replacePictures(sessionId, Map.of(smallerId, originalId));
        images.delete(smaller);
        entityManager.flush(); // the picture gone first, so its bytes are seen as unused
        imageData.deleteIfUnused(smaller.getDataId());
        state.afterCommit(() -> known.deleted(sessionId));
        return events;
    }

    /** Gives the picture another type, as what shows it changes too: until memory has both, no player gets it. */
    private void changeType(StoredImage image, ImageType type) {
        if (image.getType() == type) {
            return;
        }
        changing(Set.of(image.getId()));
        image.setType(type);
        state.afterCommit(() -> known.deleted(image.getSessionId())); // which knows its type
    }

    /** No player gets the pictures until the transaction under way has ended and memory has all of its changes. */
    private void changing(Set<UUID> imageIds) {
        imageIds.forEach(id -> known.changing(id, true));
        state.afterCompletion(() -> imageIds.forEach(id -> known.changing(id, false)));
    }

    /** Whether nothing but tokens shows the picture, nor anything else that undo can bring back. */
    private Shown shown(StoredImage image, List<PictureUse> uses) {
        if (image.getType() != ImageType.TOKEN || !uses.stream().allMatch(use -> OF_TOKENS.contains(use.kind()))) {
            return Shown.BY_OTHERS;
        }
        return undo.showsBesidesTokens(image.getSessionId(), image.getId()) ? Shown.BY_UNDO : Shown.BY_TOKENS;
    }

    /** What shows a picture: tokens alone, which any size will do for, undo's other things too, or other things. */
    private enum Shown {
        BY_TOKENS, BY_UNDO, BY_OTHERS
    }

    /**
     * The size of a picture, from the start of its bytes, and of more of them when it is not told there: never of all,
     * which may be many, for whoever asks with a tiny file. Null for one that tells it later still.
     */
    private PictureHeader.@Nullable Size sizeOfStored(StoredImage image) {
        if ("image/gif".equals(image.getContentType())) {
            throw Errors.badRequest(MOVES); // told only by all of it
        }
        for (int length : HEADER_LENGTHS) {
            byte[] start = imageData.findPieceOf(image.getDataId(), 1, length);
            PictureHeader.Size size = start == null ? null : PictureHeader.read(start);
            if (size != null) {
                return size;
            }
        }
        return null;
    }

    private static void requirePixels(Shown shown, PictureHeader.@Nullable Size was,
                                      PictureHeader.@Nullable Size now) {
        Fewer fewer = Fewer.of(was, now);
        if (was == null || now == null || fewer == null) {
            throw Errors.badRequest("The picture's size cannot be read");
        }
        if (was.redrawn() || now.redrawn()) {
            throw Errors.badRequest(MOVES);
        }
        if (fewer.none()) {
            return;
        }
        if (shown == Shown.BY_OTHERS || fewer.across() < 0 || fewer.along() < 0) {
            throw Errors.badRequest("The new file must have as many pixels as the picture");
        }
        if (!fewer.sameShape()) {
            throw Errors.badRequest("The new file must have the picture's shape");
        }
        if (shown == Shown.BY_UNDO) {
            throw Errors.conflict("Undo could still bring the picture back on a map, an object or a handout, so it "
                    + "keeps its pixels for now");
        }
    }

    /**
     * How many pixels fewer a picture has than another on its shorter side, {@code across}, and {@code along} its
     * longer, and whether it has the same shape but for the last pixel. Whichever way they lie: a photo may say how it
     * is to be turned, and is written anew as it is shown.
     */
    private record Fewer(int across, int along, boolean sameShape) {

        /** Null when the size of one cannot be read. */
        static @Nullable Fewer of(PictureHeader.@Nullable Size was, PictureHeader.@Nullable Size now) {
            if (was == null || now == null) {
                return null;
            }
            long across = Math.min(was.width(), was.height());
            long along = Math.max(was.width(), was.height());
            long newAcross = Math.min(now.width(), now.height());
            long newAlong = Math.max(now.width(), now.height());
            return new Fewer((int) (across - newAcross), (int) (along - newAlong),
                    Math.abs(across * newAlong - along * newAcross) <= along);
        }

        boolean none() {
            return across == 0 && along == 0;
        }
    }

    /** The name of the original of a picture of that name, cut so that it can be stored. */
    private static @NonNull String nameOfOriginal(String name) {
        return shortened(name, MAX_NAME_LENGTH - ORIGINAL.length()) + ORIGINAL;
    }

    /** The filename without its extension, trimmed to the stored length; a blank or missing name becomes "image". */
    static String nameFromFilename(@Nullable String filename) {
        String name = baseName(filename);
        return name.isEmpty() ? "image" : name;
    }

    /**
     * The filename without its folders and its extension, as a picture's name ({@link #pictureName}); empty when
     * nothing is left of it.
     */
    static @NonNull String baseName(@Nullable String filename) {
        if (filename == null) {
            return "";
        }
        String base = filename.substring(filename.lastIndexOf('/') + 1);
        base = base.substring(base.lastIndexOf('\\') + 1);
        int dot = base.lastIndexOf('.');
        if (dot > 0) {
            base = base.substring(0, dot);
        }
        return pictureName(base);
    }

    /**
     * A picture's name as the database can keep it and people see it ({@link VisibleText}: no control or direction
     * characters, nothing that shows as nothing at its ends), at most the stored length, cut between characters as they
     * are seen; empty when nothing is left.
     */
    static String pictureName(@Nullable String name) {
        return shortened(name == null ? "" : trimmed(name), MAX_NAME_LENGTH);
    }

    /** A picture's name, cut to {@code most} characters as {@link #pictureName} cuts it. */
    static @NonNull String shortened(String name, long most) {
        return name.length() > most ? trimmed(cut(name, Math.toIntExact(most))) : name;
    }

    /**
     * The text without NUL, which the database cannot store, nor anything else {@link VisibleText} leaves out, and
     * without what shows as nothing at its ends.
     */
    private static @NonNull String trimmed(String text) {
        return VisibleText.cleaned(text);
    }

    /** The bytes of an image the actor may see. */
    @Transactional(readOnly = true)
    public byte @NonNull [] bytes(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        requireVisible(actor, sessionId, imageId);
        return imageData.bytesOf(imageId, sessionId).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /**
     * The content type of an image the actor may see, as {@link #get} checks it, without loading the picture: for
     * serving a small copy that is cached already.
     */
    @Transactional(readOnly = true)
    public @NonNull String contentType(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        requireVisible(actor, sessionId, imageId);
        return known.contentTypeOf(sessionId, imageId).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    /** As {@link #contentType}, for the admin page: the caller has checked who may see it. */
    @Transactional(readOnly = true)
    public @NonNull String contentTypeForAdmin(UUID sessionId, UUID imageId) {
        return images.contentTypeOf(imageId, sessionId).orElseThrow(() -> Errors.notFound("Image not found"));
    }

    private void requireVisible(ParticipantPrincipal actor, UUID sessionId, UUID imageId) {
        Authorization.requireMember(actor, sessionId);
        if (!actor.isGm()) {
            // The picture of a map the players have not been shown must not leak, nor what a travel map is painted over.
            if (references.hiddenFrom(actor.participantId(), sessionId, imageId)) {
                throw Errors.notFound("Image not found");
            }
        }
    }

    /** Trusts the file contents rather than the client supplied content type. */
    static @Nullable String detectContentType(byte[] d) {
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
