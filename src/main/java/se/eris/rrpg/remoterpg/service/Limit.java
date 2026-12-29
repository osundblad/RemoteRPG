package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TravelGrid;

import java.util.List;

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
    /** The name of the party on a travel map. */
    PARTY_NAME_LENGTH("partyNameLength", 20, TravelMaps.MAX_PARTY_NAME),
    /** The title of a note or a handout, and the name of a clock or of a site on a travel map. */
    TITLE_LENGTH("titleLength", 20, BoardValidation.MAX_NOTE_TITLE),
    /** Each of the two texts of a note, a handout or a site. */
    NOTE_TEXT_LENGTH("noteTextLength", 100, BoardValidation.MAX_NOTE_TEXT),
    DICE_LENGTH("diceLength", 20, DiceNotation.MAX_LENGTH),

    CREATURE_NAME_LENGTH("creatureNameLength", 20, CampaignCreatures.MAX_NAME),
    CREATURE_FORM_LENGTH("creatureFormLength", 1_000, CampaignCreatures.MAX_FORM_LENGTH),

    /** The name of a table project, a table or a form. */
    TABLE_NAME_LENGTH("tableNameLength", 20, GeneratorService.MAX_NAME_LENGTH),
    PROJECT_DESCRIPTION_LENGTH("projectDescriptionLength", 100, GeneratorService.MAX_DESCRIPTION_LENGTH),
    /** The rows of a random table, with those of its sub-tables. */
    TABLE_ROWS("tableRows", 100, 2_000, GeneratorService.MAX_ROWS, null, null, null),
    PROJECTS_PER_USER("projectsPerUser", 1, 100, 1_000,
            Counted.YOU, "table project", "table projects"),
    TABLES_PER_PROJECT("tablesPerProject", 200, 1_000, 5_000,
            Counted.PROJECT, "table", "tables"),
    /** Hit location tables are kept as forms, so they are counted, and named, with them. */
    FORMS_PER_PROJECT("formsPerProject", 200, 1_000, 5_000,
            Counted.PROJECT, "form or hit location table", "forms and hit location tables"),
    /** The bytes of a table project's tables and forms together: what a roll, a search or a download reads. */
    PROJECT_BYTES("projectBytes", Limit.Size.MEGABYTE, 20 * Limit.Size.MEGABYTE, 50 * Limit.Size.MEGABYTE,
            null, null, null),
    /**
     * How large the tables of all the projects a campaign links to may count as ({@link TableSizes}): its sheets read
     * them to roll on them, which takes up to twelve times that in memory. No more is read to roll on one project.
     */
    CAMPAIGN_TABLE_BYTES("campaignTableBytes", Limit.Size.MEGABYTE, 20 * Limit.Size.MEGABYTE,
            50 * Limit.Size.MEGABYTE, null, null, null),

    PICTURE_NAME_LENGTH("pictureNameLength", 20, ImageService.MAX_NAME_LENGTH),
    LABEL_LENGTH("labelLength", 20, LibraryService.MAX_LABEL_LENGTH),

    MEMBERS_PER_CAMPAIGN("membersPerCampaign", 2, CampaignMembers.MAX_PARTICIPANTS,
            Counted.CAMPAIGN, "participant", "participants"),
    MAPS_PER_CAMPAIGN("mapsPerCampaign", 1, MapService.MAX_MAPS,
            Counted.CAMPAIGN, "map", "maps"),
    HANDOUTS_PER_CAMPAIGN("handoutsPerCampaign", 1, BoardValidation.MAX_HANDOUTS_PER_CAMPAIGN,
            Counted.CAMPAIGN, "handout", "handouts"),
    CLOCKS_PER_CAMPAIGN("clocksPerCampaign", 1, BoardValidation.MAX_CLOCKS_PER_CAMPAIGN,
            Counted.CAMPAIGN, "clock", "clocks"),
    CREATURES_PER_CAMPAIGN("creaturesPerCampaign", 1, CampaignCreatures.MAX_CREATURES,
            Counted.CAMPAIGN, "creature", "creatures"),

    /** How many squares a map is across, and down. */
    MAP_SQUARES("mapSquares", 50, MapService.MAX_SQUARES),
    /** How many hexes a travel map is across, and down. */
    TRAVEL_MAP_HEXES("travelMapHexes", 20, TravelGrid.MAX_SIDE),
    TOKENS_PER_MAP("tokensPerMap", 20, BoardValidation.MAX_TOKENS_PER_MAP,
            Counted.MAP, "token", "tokens"),
    /** The tokens of one player's own on a map. */
    TOKENS_PER_PLAYER("tokensPerPlayer", 1, BoardValidation.MAX_TOKENS_PER_PLAYER,
            Counted.YOU, "token on this map", "tokens on this map"),
    OBJECTS_PER_MAP("objectsPerMap", 20, BoardValidation.MAX_OBJECTS_PER_MAP,
            Counted.MAP, "object", "objects"),
    /** The tokens and objects with a light, lit or not, so that lighting one again is never refused. */
    LIGHTS_PER_MAP("lightsPerMap", 10, 500, BoardValidation.MAX_LIGHTS_PER_MAP,
            Counted.MAP, "light", "lights"),
    DARKNESS_PER_MAP("darknessPerMap", 1, BoardValidation.MAX_DARKNESS_PER_MAP,
            Counted.MAP, "area of darkness", "areas of darkness"),
    /**
     * The number of a map's lights times that of its areas of darkness, which is what working out the light takes: each
     * light is worked out among all the darkness.
     */
    LIGHTS_TIMES_DARKNESS("lightsTimesDarkness", 100, 10_000,
            (long) BoardValidation.MAX_LIGHTS_PER_MAP * BoardValidation.MAX_DARKNESS_PER_MAP, null, null, null),
    WALLS_PER_MAP("wallsPerMap", 100, BoardValidation.MAX_WALLS_PER_MAP,
            Counted.MAP, "wall", "walls"),
    FLOORS_PER_MAP("floorsPerMap", 1, FloorValues.MAX_FLOORS_PER_MAP,
            Counted.MAP, "floor", "floors"),
    NOTES_PER_MAP("notesPerMap", 1, BoardValidation.MAX_NOTES_PER_MAP,
            Counted.MAP, "note", "notes"),
    /** The sites of a travel map. */
    SITES_PER_MAP("sitesPerMap", 1, TravelMaps.MAX_SITES,
            Counted.MAP, "site", "sites"),
    DRAWINGS_PER_MAP("drawingsPerMap", 10, BoardValidation.MAX_STROKES_PER_MAP,
            Counted.MAP, "drawing", "drawings"),
    /** The drawings of all players together on a map. */
    PLAYER_DRAWINGS_PER_MAP("playerDrawingsPerMap", 10, BoardValidation.MAX_PLAYER_STROKES_PER_MAP,
            Counted.MAP, "drawing by players", "drawings by players"),

    LABELS_IN_LIBRARY("labelsInLibrary", 1, LibraryService.MAX_LABELS,
            Counted.LIBRARY, "label", "labels"),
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

    /** Whose things a limit counts, as a refusal begins: "This map has 500 tokens, the most it can have". */
    enum Counted {
        MAP("This map", " has ", "it", "it has"),
        CAMPAIGN("This campaign", " has ", "it", "it has"),
        LIBRARY("The library", " has ", "it", "it has"),
        PROJECT("This project", " has ", "it", "it has"),
        YOU("You", " have ", "you", "you have");

        private final String whose;
        private final String has;
        private final String it;
        private final String itHas;

        Counted(String whose, String has, String it, String itHas) {
            this.whose = whose;
            this.has = has;
            this.it = it;
            this.itHas = itHas;
        }
    }

    private final String key;
    private final long min;
    private final long byDefault;
    private final long max;
    /** Whose things it counts, and what one and several are called; null for one that counts nothing a thing has. */
    private final @Nullable Counted counted;
    private final @Nullable String one;
    private final @Nullable String several;

    /** A limit that is the most it can be until it is changed. */
    Limit(String key, long min, long max) {
        this(key, min, max, max, null, null, null);
    }

    /** As the one before, on how many of a thing something has. */
    Limit(String key, long min, long max, @Nullable Counted counted, @Nullable String one, @Nullable String several) {
        this(key, min, max, max, counted, one, several);
    }

    /** As the one before, with a default below the most it can be. */
    Limit(String key, long min, long byDefault, long max, @Nullable Counted counted, @Nullable String one,
          @Nullable String several) {
        this.key = key;
        this.min = min;
        this.byDefault = byDefault;
        this.max = max;
        this.counted = counted;
        this.one = one;
        this.several = several;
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

    /** Whose things it counts, and what one and several are called; empty for one that counts nothing a thing has. */
    public @NonNull List<String> words() {
        return counted == null ? List.of() : List.of(counted.whose, one, several);
    }

    /**
     * Why {@code more} things find no room beside the {@code present} when there can be {@code most}, for the user;
     * null when they do. Adding nothing always finds room, also where there is more than can be now. The frontend has
     * the same sentences ({@code roomProblem} in {@code core/limits.ts}).
     */
    @Nullable String noRoom(long present, long more, long most) {
        if (counted == null) {
            throw new IllegalStateException(this + " counts nothing");
        }
        if (hasRoom(present, more, most)) {
            return null;
        }
        String has = counted.whose + counted.has + present + " " + (present == 1 ? one : several);
        if (present == most) {
            return has + ", the most " + counted.it + " can have";
        }
        return has + " and can have at most " + most
                + (present > most ? " now; those " + counted.itHas + " stay" : ", so " + more + " more are too many");
    }

    /**
     * As {@link #noRoom}, for a player on a map: without the numbers, which count what is hidden from them too.
     */
    @Nullable String noRoomForPlayer(long present, long more, long most) {
        return hasRoom(present, more, most) ? null : "This map can have no more " + several;
    }

    private static boolean hasRoom(long present, long more, long most) {
        return more <= 0 || present + more <= most;
    }
}
