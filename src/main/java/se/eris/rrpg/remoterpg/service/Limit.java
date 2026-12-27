package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.dice.DiceNotation;

/**
 * The limits the app's pages know of, each by the key it is sent under ({@link Limits}, {@code GET /api/limits}): what
 * a field takes, and how much a campaign, a map and the image library hold.
 * <p>
 * Each has four values: the one in force, which a superadmin may change while the server runs ({@link LimitSettings}),
 * the {@linkplain #byDefault default}, and the {@linkplain #min least} and {@linkplain #max most} it may be set to. The
 * most is a constant beside the code that keeps it, which goes on refusing what is past it: a campaign file and what
 * an Undo puts back are held to that alone, so that nothing made before a limit was lowered is lost. The least leaves
 * the app usable.
 * <p>
 * The frontend has the same keys and values in {@code core/limits.ts}, for a page whose server has not answered yet
 * ({@code LimitsInFrontendTests} compares the two). Limits that only protect the server (how deep a formula nests, how
 * many requests are let in) are not listed: no page needs them.
 */
public enum Limit {

    CAMPAIGN_NAME_LENGTH("campaignNameLength", 20, SessionService.MAX_NAME_LENGTH),
    DISPLAY_NAME_LENGTH("displayNameLength", 20, DisplayNames.MAX_LENGTH),
    SESSION_NOTE_LENGTH("sessionNoteLength", 20, SessionSchedule.MAX_NOTE),

    MAP_NAME_LENGTH("mapNameLength", 20, MapService.MAX_NAME_LENGTH),
    TOKEN_NAME_LENGTH("tokenNameLength", 20, BoardValidation.MAX_TOKEN_LABEL),
    OBJECT_NAME_LENGTH("objectNameLength", 20, BoardValidation.MAX_OBJECT_NAME),
    FLOOR_NAME_LENGTH("floorNameLength", 20, FloorValues.MAX_NAME),
    /** The description of a token or an object. */
    DESCRIPTION_LENGTH("descriptionLength", 100, BoardValidation.MAX_DESCRIPTION),
    /** The title of a note or a handout, and the name of a clock. */
    TITLE_LENGTH("titleLength", 20, BoardValidation.MAX_NOTE_TITLE),
    /** Each of the two texts of a note or a handout. */
    NOTE_TEXT_LENGTH("noteTextLength", 100, BoardValidation.MAX_NOTE_TEXT),
    DICE_LENGTH("diceLength", 20, DiceNotation.MAX_LENGTH),

    CREATURE_NAME_LENGTH("creatureNameLength", 20, CampaignCreatures.MAX_NAME),
    CREATURE_FORM_LENGTH("creatureFormLength", 1_000, CampaignCreatures.MAX_FORM_LENGTH),

    /** The name of a table project, a table or a form. */
    TABLE_NAME_LENGTH("tableNameLength", 20, GeneratorService.MAX_NAME_LENGTH),
    PROJECT_DESCRIPTION_LENGTH("projectDescriptionLength", 100, GeneratorService.MAX_DESCRIPTION_LENGTH),

    PICTURE_NAME_LENGTH("pictureNameLength", 20, ImageService.MAX_NAME_LENGTH),
    LABEL_LENGTH("labelLength", 20, LibraryService.MAX_LABEL_LENGTH),

    MEMBERS_PER_CAMPAIGN("membersPerCampaign", 2, CampaignMembers.MAX_PARTICIPANTS),
    MAPS_PER_CAMPAIGN("mapsPerCampaign", 1, MapService.MAX_MAPS),
    HANDOUTS_PER_CAMPAIGN("handoutsPerCampaign", 1, BoardValidation.MAX_HANDOUTS_PER_CAMPAIGN),
    CLOCKS_PER_CAMPAIGN("clocksPerCampaign", 1, BoardValidation.MAX_CLOCKS_PER_CAMPAIGN),
    CREATURES_PER_CAMPAIGN("creaturesPerCampaign", 1, CampaignCreatures.MAX_CREATURES),

    /** How many squares a map is across, and down. */
    MAP_SQUARES("mapSquares", 50, MapService.MAX_SQUARES),
    TOKENS_PER_MAP("tokensPerMap", 20, BoardValidation.MAX_TOKENS_PER_MAP),
    /** The tokens of one player's own on a map. */
    TOKENS_PER_PLAYER("tokensPerPlayer", 1, BoardValidation.MAX_TOKENS_PER_PLAYER),
    OBJECTS_PER_MAP("objectsPerMap", 20, BoardValidation.MAX_OBJECTS_PER_MAP),
    WALLS_PER_MAP("wallsPerMap", 100, BoardValidation.MAX_WALLS_PER_MAP),
    FLOORS_PER_MAP("floorsPerMap", 1, FloorValues.MAX_FLOORS_PER_MAP),
    NOTES_PER_MAP("notesPerMap", 1, BoardValidation.MAX_NOTES_PER_MAP),
    DRAWINGS_PER_MAP("drawingsPerMap", 10, BoardValidation.MAX_STROKES_PER_MAP),
    /** The drawings of all players together on a map. */
    PLAYER_DRAWINGS_PER_MAP("playerDrawingsPerMap", 10, BoardValidation.MAX_PLAYER_STROKES_PER_MAP),

    LABELS_IN_LIBRARY("labelsInLibrary", 1, LibraryService.MAX_LABELS),
    /** The library's pictures changed at once (labels, trash, restore, delete). */
    LIBRARY_PICTURES_PER_CHANGE("libraryPicturesPerChange", 1, LibraryService.MAX_BATCH),
    LIBRARY_PICTURES_PER_DOWNLOAD("libraryPicturesPerDownload", 1, LibraryService.MAX_DOWNLOAD),
    /** The bytes of a picture added to the library, unless the server is configured otherwise. */
    LIBRARY_PICTURE_BYTES("libraryPictureBytes", Limit.Size.MEGABYTE, 20 * Limit.Size.MEGABYTE),
    /** The bytes of a picture a player uploads. */
    PLAYER_PICTURE_BYTES("playerPictureBytes", Limit.Size.MEGABYTE, ImageService.MAX_PLAYER_UPLOAD_BYTES),
    /** The bytes of any file uploaded, unless the server is configured otherwise. */
    UPLOAD_BYTES("uploadBytes", Limit.Size.MEGABYTE, 100 * Limit.Size.MEGABYTE);

    /** The sizes the limits above are written with (an enum's own constants come too late for them). */
    private static final class Size {
        private static final long MEGABYTE = 1024 * 1024;
    }

    private final String key;
    private final long min;
    private final long byDefault;
    private final long max;

    /** A limit that is the most it can be until it is changed. */
    Limit(String key, long min, long max) {
        this(key, min, max, max);
    }

    Limit(String key, long min, long byDefault, long max) {
        this.key = key;
        this.min = min;
        this.byDefault = byDefault;
        this.max = max;
    }

    /** What the limit is called in {@code GET /api/limits}. */
    public @NonNull String key() {
        return key;
    }

    /** The least it can be set to. */
    public long min() {
        return min;
    }

    /** What it is until a superadmin changes it, unless the server is configured otherwise. */
    public long byDefault() {
        return byDefault;
    }

    /** The most it can be set to, unless the server is configured otherwise. */
    public long max() {
        return max;
    }
}
