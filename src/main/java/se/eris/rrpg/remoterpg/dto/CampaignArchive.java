package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.ClockKind;
import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.domain.GridShape;
import se.eris.rrpg.remoterpg.domain.MapKind;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.Distances;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.Stairs;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallThickness;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The {@code campaign.json} of an exported campaign. The archive also holds every image as a file, named by
 * {@link ImageEntry#file()}. Ids are those of the exporting installation; they only link the entries together and
 * are replaced on import. Participants are left out: their rejoin keys are secrets, and an imported campaign starts
 * with only the importing game master.
 *
 * <p>Kept apart from the board DTOs so the file format can stay stable while the websocket protocol changes.
 * Bump {@link #FORMAT_VERSION} when an exported file would no longer be read correctly.
 *
 * <p>{@code states} is missing from archives made before campaigns had PC/NPC states; those get the defaults.
 * {@code hitPoints} is missing from archives made before campaigns had hit point settings; those get the default
 * hit locations, with hit points not tracked. {@code stats} and {@code sheets} are missing from archives made before
 * PCs/NPCs had sheets; those get the default stats and no sheets. {@code skills} is missing from archives made before
 * campaigns had a list of skills; those get an empty list. {@code trackExperience} is missing from archives made before
 * skills had experience; those do not track it. {@code statModifierStyle} is missing from archives made before stats
 * had modifiers; those show them as CHEVRON. {@code gear}, the library of gear, is missing from archives made before
 * gear; those get none. {@code weapons}, the library's weapons, is missing from archives made before weapons.
 * {@code derivedValues} is missing from archives made before sheets had values worked out from their stats; those
 * get none. {@code sheetLayout} is how the sheets are laid out, missing (the default layout) from archives made before
 * sheets had layouts and from campaigns using the default; {@code sheetPanelLayout}, the Sheet panel's,
 * is missing (as the full sheet) from those made before it had one of its own. {@code fields} are the campaign's
 * attributes, missing (none) from archives made before sheets had fields. {@code initiative} is how the fights decide
 * who acts when, null when the campaign does not use initiative and missing from archives made before it could.
 * {@code campaignImageId} is the id of the campaign's picture among {@code images}, null without one and missing from
 * archives made before campaigns had a picture. {@code tests} is how the tests rolled from the sheets are rolled and
 * judged, missing (the defaults) from archives made before sheets could roll. {@code distances} is how long a square
 * is and how its diagonals count, missing (the defaults) from archives made before the ruler. {@code handouts} are the
 * campaign's handouts, missing (none) from archives made before handouts. {@code creatures} is the creature library,
 * missing (none) from archives made before it. {@code resources} are what the sheets spend and get back and
 * {@code rests} the rests that bring them back, both missing (none, and the one rest "Rest") from archives made before
 * resources. {@code safetyCard} is whether everybody has the safety card, missing (on) from archives made before it.
 * {@code clocks} are the campaign's clocks, missing (none) from archives made before clocks. {@code time} is its
 * in-game time, missing (not kept) from archives made before it. {@code tools} names the tools of the board the
 * campaign has (see {@code BoardTool}), missing (every one) from archives made before a campaign could go without them;
 * a name of no known tool is left out. {@code tokenPictureSize} is how large pictures uploaded for tokens are made,
 * missing (256) from archives made before it.
 */
public record CampaignArchive(
        int formatVersion,
        Instant exportedAt,
        String name,
        boolean playersMoveAnyPc,
        boolean playersAddTokens,
        boolean playersDraw,
        int doorThickness,
        Instant createdAt,
        List<ImageEntry> images,
        List<MapEntry> maps,
        List<StateEntry> states,
        HitPointsEntry hitPoints,
        List<StatEntry> stats,
        List<SheetEntry> sheets,
        List<SkillEntry> skills,
        Boolean trackExperience,
        StatModifierStyle statModifierStyle,
        List<GearEntry> gear,
        List<GearEntry> weapons,
        List<DerivedValue> derivedValues,
        SheetLayoutNode sheetLayout,
        SheetLayoutNode sheetPanelLayout,
        List<SheetField> fields,
        InitiativeRules initiative,
        Integer mediumWallThickness,
        Integer thickWallThickness,
        UUID campaignImageId,
        TestRules tests,
        Distances distances,
        List<HandoutEntry> handouts,
        List<CreatureEntry> creatures,
        List<Resource> resources,
        List<Rest> rests,
        Boolean safetyCard,
        List<ClockEntry> clocks,
        GameTime time,
        List<String> tools,
        Integer tokenPictureSize) {

    public static final int FORMAT_VERSION = 1;

    /**
     * The campaign's hit point settings, with the hit location tables in the GM's order. {@code hitLocationsUsed} is
     * missing (used) in older archives, {@code locationsReduceTotal} (off) in those made before it could be set.
     * {@code armorEnabled} is missing (off) in archives made before armor. Archives made before there could be several
     * tables have no {@code tables} but the die, locations and {@code totalBox} of a single one; the others have none of
     * those. {@code hitRollsInLog} is missing (on) in archives made before hit locations could be rolled.
     */
    public record HitPointsEntry(boolean enabled, boolean totalHpUsed, Boolean hitLocationsUsed, Integer die,
                                 List<HitLocationEntry> locations, Boolean locationsReduceTotal,
                                 HitLocationDto.Box totalBox, Boolean armorEnabled, List<TableEntry> tables,
                                 Boolean hitRollsInLog) {
    }

    /**
     * A hit location table: the ways its locations are rolled for ({@code rolls}, each with its die), the locations in
     * the GM's order, and the boxes of Total HP and of the roll button in its figure of a body (missing when not
     * placed, and in older archives). Archives made before a table could be rolled on in several ways have no
     * {@code rolls} but the {@code die} of the one way, and none since has a die.
     */
    public record TableEntry(String name, Integer die, List<HitRoll> rolls, List<HitLocationEntry> locations,
                             HitLocationDto.Box totalBox, HitLocationDto.Box rollBox) {
    }

    /**
     * A hit location: its range of each of the table's {@code rolls} (null where a roll never hits it), and its box in
     * the figure of a body (missing when not placed, and in older archives). Archives made before a table could be
     * rolled on in several ways have the one range as {@code rollFrom..rollTo} instead. {@code number} is what sheets
     * refer to it by; missing from archives made before locations had numbers, whose locations get 1, 2, ... in order.
     */
    public record HitLocationEntry(String name, Integer rollFrom, Integer rollTo, List<RollRange> rolls,
                                   HitLocationDto.Box box, Integer number) {
    }

    /** A stat from the campaign's list; sheets refer to it by abbreviation. */
    public record StatEntry(String name, String abbreviation) {
    }

    /** An entry of the campaign's list of skills: a skill, or the name of the group the skills after it are in. */
    public record SkillEntry(String name, boolean group) {
    }

    /**
     * The sheet of the character the tokens with this {@code characterId} belong to: stat values by abbreviation,
     * skills in order, and max and current HP, in total (null if none) and by hit location. {@code experience} is
     * the experience in skills by name, only those with some; missing from archives made before skills had it.
     * {@code heldExperience} is the same for the experience the GM has not granted yet. {@code statModifiers} are the
     * temporary modifiers of stats by abbreviation, only those with one; missing from archives made before stats had
     * them. {@code totalAp} is the base armor points of Total HP, and {@code gear} the sheet's gear; both missing from
     * archives made before armor and gear. {@code table} is the name of the hit location table the character uses;
     * missing: the campaign's first. {@code weapons} is the sheet's weapons; missing from archives made before them.
     * {@code fields} are the sheet's field values by key; missing from archives made before sheets had fields.
     * {@code resources} are how much it has of the campaign's resources by name, with its own maximum of those where
     * each character has one; missing from archives made before resources, and when it has what they start with.
     */
    public record SheetEntry(UUID characterId, Map<String, Integer> stats, Map<String, Integer> skills,
                             Integer totalMax, Integer totalCurrent, List<LocationHpEntry> locations,
                             Map<String, Integer> experience, Map<String, Integer> heldExperience,
                             Map<String, Integer> statModifiers, Integer totalAp, List<GearEntry> gear,
                             String table, List<GearEntry> weapons, Map<String, String> fields,
                             Map<String, ResourceValue> resources) {

        /** Without resources, as archives made before them. */
        public SheetEntry(UUID characterId, Map<String, Integer> stats, Map<String, Integer> skills,
                          Integer totalMax, Integer totalCurrent, List<LocationHpEntry> locations,
                          Map<String, Integer> experience, Map<String, Integer> heldExperience,
                          Map<String, Integer> statModifiers, Integer totalAp, List<GearEntry> gear,
                          String table, List<GearEntry> weapons, Map<String, String> fields) {
            this(characterId, stats, skills, totalMax, totalCurrent, locations, experience, heldExperience,
                    statModifiers, totalAp, gear, table, weapons, fields, null);
        }
    }

    /**
     * A piece of gear, in the campaign's library or on a sheet ({@code on}, missing in the library): armor points
     * {@code ap} at every location and {@code locationAp} by hit location number, stat changes by abbreviation and
     * skill changes by name. Archives made before gear had AP per location have {@code ap} at the {@code locations}
     * numbers instead (none: every location). A weapon also has {@code damage}, its max {@code durability} and, on a
     * sheet, the {@code durabilityCurrent} left, the name of the {@code skill} it is used with, and its {@code type}
     * (melee, thrown or ranged; missing from archives made before weapons had types).
     */
    public record GearEntry(String name, Boolean on, Integer ap, Map<Integer, Integer> locationAp,
                            List<Integer> locations, Map<String, Integer> stats, Map<String, Integer> skills,
                            String damage, Integer durability, Integer durabilityCurrent, String skill, String type) {

        /** A piece without a weapon type. */
        public GearEntry(String name, Boolean on, Integer ap, Map<Integer, Integer> locationAp,
                         List<Integer> locations, Map<String, Integer> stats, Map<String, Integer> skills,
                         String damage, Integer durability, Integer durabilityCurrent, String skill) {
            this(name, on, ap, locationAp, locations, stats, skills, damage, durability, durabilityCurrent, skill,
                    null);
        }
    }

    /**
     * The HP at the hit location with this {@code number}; {@code name} is only there to make the file readable.
     * {@code number} is missing from archives made before locations had numbers; those are matched by name.
     * {@code ap} is the base armor points there, missing from archives made before armor. {@code table} is the name of
     * the hit location table the location is in, when that is not the sheet's own; such HP is kept for when the
     * character uses that table again.
     */
    public record LocationHpEntry(String name, int max, int current, Integer number, Integer ap, String table) {

        /** How a sheet refers to the location: by number, or by name in archives made before locations had numbers. */
        public String fileKey() {
            // TODO: drop the name once archives from before location numbers are no longer imported.
            return number != null ? number.toString() : name;
        }
    }

    /**
     * A state from the campaign's list; tokens refer to it by name. {@code mayAct} is missing from archives made before
     * states could keep a PC/NPC from acting; those may act, except the default stunned, paralyzed and dead ones.
     * {@code countsAt} is missing from those made before states could count down at turns: at the new round.
     */
    public record StateEntry(String name, String icon, boolean hasDuration, Boolean mayAct,
                             CampaignState.CountsAt countsAt) {
    }

    /**
     * A state a token is in, by name; {@code turnsLeft} is null when it lasts until cleared. {@code turnOf} is the id,
     * in the archive, of the entry of the map's fight on whose turns it counts down; null for its own PC/NPC's.
     */
    public record TokenStateEntry(String name, Integer turnsLeft, UUID turnOf) {
    }

    /**
     * {@code file} is the path of the image's bytes inside the archive. {@code folder} is missing from archives made
     * before images had folders. A floor's texture is a BACKGROUND, the type that archives had before floors and earlier
     * versions read, with {@code floor} set; {@code builtin} is which texture of the app's own it is, or null.
     */
    public record ImageEntry(UUID id, String name, String folder, ImageType type, String contentType, String file,
                             Instant createdAt, Boolean floor, String builtin) {
    }

    /**
     * {@code backgroundColor} is missing from archives made before maps had one; they get the default. Likewise
     * {@code defaultVisionRadius}, missing from archives made before maps had their own, and {@code turnsEnabled} and
     * {@code turn}, missing from archives made before turns were tracked: those maps get turns off at Turn 1.
     * {@code statesEnabled} is missing from archives made before PC/NPC states; those maps have them off.
     * {@code stateTurnsGmOnly} is missing from archives made before it was an option; those maps show the turns left
     * to the GM only. A null placement area ({@code pcArea}, {@code npcArea}, {@code objectArea}) is the default one;
     * they are missing from archives made before maps had them. {@code dark}, {@code ambientLight},
     * {@code bakedLighting} and {@code ambientSight} are missing from archives made before light; those maps are not dark.
     * {@code floors} is missing from archives made before floors, which have none. {@code combat} is the fight on the
     * map, its entries naming the tokens by their {@link TokenEntry#id()}; null when there is none, and missing from
     * archives made before fights. {@code hatching} and {@code hatchingColor} (null: the walls' colors) are missing from
     * archives made before Dyson hatching; those maps have none. {@code backgroundDesign} is what the background
     * generator made the map's picture from, its picture by its id in the archive; null when it has none, and missing
     * from archives made before the generator kept designs. {@code scale} is how long a square is on the map, null for
     * the campaign's, and missing from archives made before the ruler. {@code tokenSnap} is where tokens may be put
     * down on the map, null for the campaign's, and missing from archives made before each map had its own.
     * {@code highestAbove} and {@code deepestBelow} are how far above and below the ground the PCs and NPCs may go on
     * the map, in squares; missing from archives made before maps had them, whose maps keep everybody on the ground.
     * {@code gridShape} is whether the map's grid is squares or hexes; missing from archives made before hexes, whose
     * maps have squares. {@code wallsStopTokens} is whether walls stop the tokens the players drag across them; missing
     * from archives made before the option, whose maps let them through. {@code wallsRouteTokens} is whether those
     * tokens go round the walls; missing from archives made before that option, whose maps have it on.
     * {@code exploreAlongWay} is whether what a PC sees on its way is explored too; missing from archives made before
     * that option, whose maps have it on. {@code kind} is what the map is for; missing from archives made before travel
     * maps. {@code travel} is what is on a travel map, null for another.
     */
    public record MapEntry(
            UUID id,
            String name,
            UUID mapImageId,
            int worldWidth,
            int worldHeight,
            int originX,
            int originY,
            boolean showGrid,
            double imageScale,
            int imageOffsetX,
            int imageOffsetY,
            double gridOpacity,
            String gridColor,
            boolean fogEnabled,
            boolean autoRecalculateFog,
            boolean revealed,
            int sortOrder,
            Instant createdAt,
            List<TokenEntry> tokens,
            List<WallEntry> walls,
            List<StrokeEntry> strokes,
            List<NoteEntry> notes,
            FogEntry fog,
            List<ObjectEntry> objects,
            String backgroundColor,
            Integer defaultVisionRadius,
            Boolean turnsEnabled,
            Integer turn,
            Boolean statesEnabled,
            Boolean stateTurnsGmOnly,
            AreaDto pcArea,
            AreaDto npcArea,
            AreaDto objectArea,
            Boolean dark,
            String ambientLight,
            Boolean bakedLighting,
            Integer ambientSight,
            List<FloorEntry> floors,
            Combat combat,
            Boolean hatching,
            String hatchingColor,
            BackgroundDesignDto backgroundDesign,
            SquareScale scale,
            TokenSnap tokenSnap,
            Integer highestAbove,
            Integer deepestBelow,
            GridShape gridShape,
            Boolean wallsStopTokens,
            Boolean wallsRouteTokens,
            Boolean exploreAlongWay,
            MapKind kind,
            TravelDto travel) {

        /** The map with these tokens, hidden, and without what the PCs have seen and done on it, or a fight. */
        public @NonNull MapEntry fresh(List<TokenEntry> tokens) {
            return new MapEntry(id, name, mapImageId, worldWidth, worldHeight, originX, originY, showGrid, imageScale,
                    imageOffsetX, imageOffsetY, gridOpacity, gridColor, fogEnabled, autoRecalculateFog, false, sortOrder,
                    createdAt, tokens, walls, strokes, notes, null, objects, backgroundColor, defaultVisionRadius,
                    turnsEnabled, null, statesEnabled, stateTurnsGmOnly, pcArea, npcArea, objectArea, dark,
                    ambientLight, bakedLighting, ambientSight, floors, null, hatching, hatchingColor,
                    backgroundDesign, scale, tokenSnap, highestAbove, deepestBelow, gridShape, wallsStopTokens,
                    wallsRouteTokens, exploreAlongWay, kind,
                    travel == null ? null : travel.fresh());
        }
    }

    /**
     * Tokens lose their owner: the players they belonged to are not part of the archive. {@code revealed} is missing
     * from archives made before NPCs could be hidden; those tokens were always visible. Tokens with the same
     * {@code characterId} are copies of one another; it is missing from archives made before copies were linked, and
     * each of those tokens is then a character of its own. {@code rotation} is missing from archives made before tokens
     * could be turned; those tokens face up. {@code acted} is missing from archives made before turns were tracked;
     * those tokens have not acted. {@code states} is missing from archives made before PC/NPC states. {@code darkSight}
     * and {@code light} are missing from archives made before light; those tokens have none. {@code id} names the token
     * for the map's fight; missing from archives made before fights. {@code size} is how many squares across it is
     * (see TokenSize); missing from archives made before token sizes, whose tokens are 1 square across.
     */
    public record TokenEntry(TokenType type, String label, String description, double x, double y, String color,
                             UUID imageId, int visionRadius, Instant createdAt, Boolean revealed, UUID characterId,
                             Double rotation, Boolean acted, List<TokenStateEntry> states, Integer darkSight,
                             Light light, UUID id, Double size, Integer elevation) {

        /** The token in these states, without its character's sheet; an NPC hidden. */
        public @NonNull TokenEntry fresh(List<TokenStateEntry> states, boolean acted) {
            return new TokenEntry(type, label, description, x, y, color, imageId, visionRadius, createdAt, false, null,
                    rotation, acted, states, darkSight, light, id, size, elevation);
        }
    }

    /**
     * {@code objectId} is the {@link ObjectEntry#id()} of the object the wall belongs to (a house's wall, door or
     * window); null for a wall of its own, and missing from archives made before walls could belong to objects.
     * {@code thickness} is missing from archives made before walls had one: those walls are thin; {@code cap} from
     * archives made before walls had ends of their own: those walls have round ends. {@code bends} are the points between
     * its ends, x, y, x, y, ...; missing for a straight wall. {@code curveId} is the same for the pieces of a wall that
     * bent and the secret doors in it; missing for all others.
     */
    public record WallEntry(UUID id, double x1, double y1, double x2, double y2, WallKind kind, boolean doorOpen,
                            boolean revealed, String color, Instant createdAt, UUID objectId,
                            WallThickness thickness, WallCap cap,
                            @JsonInclude(JsonInclude.Include.NON_NULL) List<Double> bends,
                            @JsonInclude(JsonInclude.Include.NON_NULL) UUID curveId) {
    }

    /** {@code points} is a flat list: x0, y0, x1, y1, ... in map pixel coordinates. */
    public record StrokeEntry(String color, double width, List<Double> points, boolean playerDrawn,
                              Instant createdAt) {
    }

    /** {@code points} is a flat list of the corners; the floors are in the order they are stacked, bottom first. */
    public record FloorEntry(String name, List<Double> points, UUID imageId, double tileSquares, double rotation,
                             double offsetX, double offsetY, double softEdge, double opacity, Instant createdAt) {
    }

    /**
     * A handout. {@code imageId} is the id of its picture among the archive's images, null for none. Whom it is for,
     * when that is not every player, stays behind with the players (who are not archived). {@code recapOf} is when the
     * session a recap tells of started, null for an ordinary handout (and missing from archives made before recaps).
     */
    public record HandoutEntry(String title, String playerText, String gmText, UUID imageId, boolean revealed,
                               boolean toAll, Instant shownAt, Instant createdAt, Instant recapOf) {
    }

    /**
     * A clock: its name, how many segments it has and how many are filled, its kind, and whether the players see it,
     * it is on the board, and the players may fill it.
     */
    public record ClockEntry(String name, int segments, int filled, ClockKind kind, boolean shown, boolean pinned,
                             boolean playersFill, Instant createdAt) {
    }

    /**
     * A creature of the library: its form text (missing reads as empty), its description (null: the one each
     * filled-in form gives), its tokens' size in squares, color and picture ({@code imageId} among the archive's
     * images, null: none), and the table project's form it was copied from ({@code source}, null for none). The tables
     * its form rolls on are not in the archive, and the campaign made from it links to no table project, so its GM
     * links them again.
     */
    public record CreatureEntry(String name, String form, String description, Double size, String color,
                                UUID imageId, CreatureSource source) {
    }

    public record NoteEntry(String title, String playerText, String gmText, double x, double y, boolean revealed,
                            Instant createdAt) {
    }

    /**
     * Missing from archives made before maps had objects. {@code blocksVision} is missing from archives made before
     * objects could block the view; those objects did not. {@code round} is missing from archives made before round
     * objects; those objects were rectangles. {@code color} is missing from archives made before objects had one;
     * those objects were gray. {@code description} is missing from archives made before objects had one.
     * {@code visionLimit} is null for objects that are not darkness, and missing from archives made before darkness.
     * {@code opacity} is missing from archives made before objects had one; those objects were solid.
     * {@code overheadImageId} is null for objects without an overhead picture, and missing from archives made before
     * them. {@code id} names the object for the walls that belong to it; missing from archives made before walls
     * could. {@code locked} is missing from archives made before objects could be locked; those objects were not.
     * {@code light} is null for objects that give none, and missing from archives made before light. {@code stairs} is
     * null for objects that are no stairs, and missing from archives made before stairs led anywhere.
     */
    public record ObjectEntry(String name, UUID imageId, double x, double y, double width, double height,
                              double rotation, boolean playersCanMove, boolean revealed, Instant createdAt,
                              Boolean blocksVision, Boolean round, String color, String description,
                              Integer visionLimit, Double opacity, UUID overheadImageId, UUID id,
                              Boolean locked, Light light, Stairs stairs) {
    }

    /**
     * What the PCs have seen, base64 encoded as stored by the fog service. {@code seenWalls} refers to the walls by
     * their {@link WallEntry#id()}. Older archives hold the PCs' exact fields of vision too ({@code sight} and
     * {@code litSight}), which are left out when they are read.
     */
    public record FogEntry(String visible, String explored, @Nullable String dim, String seenWalls) {
    }
}
