package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.TravelGrid;

/**
 * The limits the app's pages know of, each by the key it is sent under ({@link Limits}, {@code GET /api/limits}): what
 * a field takes, and how much a campaign, a map and the image library hold. A limit is a constant beside the code that
 * keeps it, which goes on refusing what is past it whatever a page lets through; this names it for the pages.
 * <p>
 * The frontend has the same keys and values in {@code core/limits.ts}, for a page whose server has not answered yet
 * ({@code LimitsInFrontendTests} compares the two). Limits that only protect the server (how deep a formula nests, how
 * many requests are let in) are not listed: no page needs them.
 */
public enum Limit {

    CAMPAIGN_NAME_LENGTH("campaignNameLength", SessionService.MAX_NAME_LENGTH),
    DISPLAY_NAME_LENGTH("displayNameLength", DisplayNames.MAX_LENGTH),
    SESSION_NOTE_LENGTH("sessionNoteLength", SessionSchedule.MAX_NOTE),

    MAP_NAME_LENGTH("mapNameLength", MapService.MAX_NAME_LENGTH),
    TOKEN_NAME_LENGTH("tokenNameLength", BoardValidation.MAX_TOKEN_LABEL),
    OBJECT_NAME_LENGTH("objectNameLength", BoardValidation.MAX_OBJECT_NAME),
    FLOOR_NAME_LENGTH("floorNameLength", FloorValues.MAX_NAME),
    /** The description of a token or an object. */
    DESCRIPTION_LENGTH("descriptionLength", BoardValidation.MAX_DESCRIPTION),
    /** The name of the party on a travel map. */
    PARTY_NAME_LENGTH("partyNameLength", TravelMaps.MAX_PARTY_NAME),
    /** The title of a note or a handout, and the name of a clock or of a site on a travel map. */
    TITLE_LENGTH("titleLength", BoardValidation.MAX_NOTE_TITLE),
    /** Each of the two texts of a note, a handout or a site. */
    NOTE_TEXT_LENGTH("noteTextLength", BoardValidation.MAX_NOTE_TEXT),
    DICE_LENGTH("diceLength", DiceNotation.MAX_LENGTH),

    CREATURE_NAME_LENGTH("creatureNameLength", CampaignCreatures.MAX_NAME),
    CREATURE_FORM_LENGTH("creatureFormLength", CampaignCreatures.MAX_FORM_LENGTH),

    /** The name of a table project, a table or a form. */
    TABLE_NAME_LENGTH("tableNameLength", GeneratorService.MAX_NAME_LENGTH),
    PROJECT_DESCRIPTION_LENGTH("projectDescriptionLength", GeneratorService.MAX_DESCRIPTION_LENGTH),

    PICTURE_NAME_LENGTH("pictureNameLength", ImageService.MAX_NAME_LENGTH),
    LABEL_LENGTH("labelLength", LibraryService.MAX_LABEL_LENGTH),

    MEMBERS_PER_CAMPAIGN("membersPerCampaign", CampaignMembers.MAX_PARTICIPANTS),
    MAPS_PER_CAMPAIGN("mapsPerCampaign", MapService.MAX_MAPS),
    HANDOUTS_PER_CAMPAIGN("handoutsPerCampaign", BoardValidation.MAX_HANDOUTS_PER_CAMPAIGN),
    CLOCKS_PER_CAMPAIGN("clocksPerCampaign", BoardValidation.MAX_CLOCKS_PER_CAMPAIGN),
    CREATURES_PER_CAMPAIGN("creaturesPerCampaign", CampaignCreatures.MAX_CREATURES),

    /** How many squares a map is across, and down. */
    MAP_SQUARES("mapSquares", MapService.MAX_SQUARES),
    /** How many hexes a travel map is across, and down. */
    TRAVEL_MAP_HEXES("travelMapHexes", TravelGrid.MAX_SIDE),
    TOKENS_PER_MAP("tokensPerMap", BoardValidation.MAX_TOKENS_PER_MAP),
    /** The tokens of one player's own on a map. */
    TOKENS_PER_PLAYER("tokensPerPlayer", BoardValidation.MAX_TOKENS_PER_PLAYER),
    OBJECTS_PER_MAP("objectsPerMap", BoardValidation.MAX_OBJECTS_PER_MAP),
    WALLS_PER_MAP("wallsPerMap", BoardValidation.MAX_WALLS_PER_MAP),
    FLOORS_PER_MAP("floorsPerMap", FloorValues.MAX_FLOORS_PER_MAP),
    NOTES_PER_MAP("notesPerMap", BoardValidation.MAX_NOTES_PER_MAP),
    DRAWINGS_PER_MAP("drawingsPerMap", BoardValidation.MAX_STROKES_PER_MAP),
    /** The drawings of all players together on a map. */
    PLAYER_DRAWINGS_PER_MAP("playerDrawingsPerMap", BoardValidation.MAX_PLAYER_STROKES_PER_MAP),

    LABELS_IN_LIBRARY("labelsInLibrary", LibraryService.MAX_LABELS),
    /** The library's pictures changed at once (labels, trash, restore, delete). */
    LIBRARY_PICTURES_PER_CHANGE("libraryPicturesPerChange", LibraryService.MAX_BATCH),
    LIBRARY_PICTURES_PER_DOWNLOAD("libraryPicturesPerDownload", LibraryService.MAX_DOWNLOAD),
    /** The bytes of a picture added to the library, unless the server is configured otherwise. */
    LIBRARY_PICTURE_BYTES("libraryPictureBytes", 20L * 1024 * 1024),
    /** The bytes of a picture a player uploads. */
    PLAYER_PICTURE_BYTES("playerPictureBytes", ImageService.MAX_PLAYER_UPLOAD_BYTES),
    /** The bytes of any file uploaded, unless the server is configured otherwise. */
    UPLOAD_BYTES("uploadBytes", 100L * 1024 * 1024);

    private final String key;
    private final long max;

    Limit(String key, long max) {
        this.key = key;
        this.max = max;
    }

    /** What the limit is called in {@code GET /api/limits}. */
    public @NonNull String key() {
        return key;
    }

    /** The most that is taken. */
    public long max() {
        return max;
    }
}
