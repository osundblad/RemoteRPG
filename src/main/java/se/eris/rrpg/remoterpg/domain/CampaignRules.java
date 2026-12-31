package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.With;

import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * The GM's options for the whole campaign, kept as JSON on it. An option that is missing (null, e.g. one added after
 * the campaign was saved) gets its default here, so none is ever null.
 *
 * @param playersMoveAnyPc     players may move every PC token, whoever owns it (default true)
 * @param playersAddTokens     players may add PC tokens, which become theirs (default true)
 * @param playersDraw          players may draw on the board and clear the players' drawings (default true)
 * @param doorThickness        how thick doors are drawn, in world pixels (default 16; below 1 is the default)
 * @param hitPointsEnabled     hit points are tracked, with hit locations when the campaign has any (default false)
 * @param totalHpUsed          PCs/NPCs have Total HP, besides any hit locations (default true)
 * @param hitLocationsUsed     PCs/NPCs have the hit locations; when not, they are kept for later (default true)
 * @param locationsReduceTotal damage to a hit location also comes off Total HP, and healing puts it back
 *                             (default false)
 * @param armorEnabled         with hit points, PCs/NPCs have armor points, per hit location when those are used
 *                             (default false)
 * @param trackExperience      PCs/NPCs collect experience in their skills (default false)
 * @param statModifierStyle    how sheets show stats with a temporary modifier (default {@link StatModifierStyle#CHEVRON})
 * @param derivedValues        values every sheet shows, worked out from its stats (default none)
 * @param tablesProjectIds     the generator projects whose tables the derived values may roll on, the first first:
 *                             of tables with the same name the one of the project highest up counts (default none)
 * @param hitRollsInLog        a hit location rolled with the roll button of the hit point figure is rolled in the
 *                             campaign's dice log, for all to see; when not, only in the figure (default true)
 * @param fields               the attributes, what each sheet can say besides its stats, such as a race: formulas read a
 *                             sheet's value by the attribute's key ({@code $ras}) (default none)
 * @param tokenSnap            where tokens may be put down on the maps that have no placement of their own
 *                             ({@link MapRules#tokenSnap()}): the campaign's from before each map had its own, no
 *                             longer changed (default {@link TokenSnap#FREE})
 * @param initiative           how fights decide who acts when; null while the campaign does not use initiative
 *                             (default null)
 * @param mediumWallThickness  how thick medium walls are drawn, in world pixels (default 18; below 1 is the default)
 * @param thickWallThickness   how thick thick walls are drawn, in world pixels (default 30; below 1 is the default)
 * @param campaignImageId      the campaign's picture, one of its images, shown on the home page of everybody in it
 *                             (default null: none)
 * @param tests                how the tests rolled from a sheet's skills and stats are rolled and judged (default
 *                             {@link TestRules#DEFAULT})
 * @param distances            how long a square is and how its diagonals count (default {@link Distances#DEFAULT})
 * @param discord              what is posted in the campaign's Discord channel, once one is connected (default
 *                             {@link DiscordOptions#DEFAULT}); the campaign's own, so in neither the Game System file
 *                             nor the campaign file
 * @param resources            what the sheets spend and get back, such as magic points or Bennies, in order (default
 *                             none)
 * @param rests                the rests the GM gives the PCs, which bring resources back, in order: each also does what
 *                             the ones before it do (default {@link Rest#DEFAULT}, never empty)
 * @param safetyCard           everybody has the safety card on the board, to ask the table without their name to skip,
 *                             pause or take back what is happening (default true)
 * @param playersFrozen        players can change nothing on the maps for now, whatever the rules above allow: not
 *                             move, turn, resize, light or raise a PC, add or remove one, or move an object; their
 *                             sheets still work. For the GM's break and between sessions, when moving PCs would
 *                             reveal the map (default false)
 * @param tools                the sections of the board the campaign has besides those it always has ("Tools on the
 *                             board", see {@link BoardTool}); a new campaign gets its creator's defaults (default
 *                             {@link BoardTool#ALL}: a campaign from before it could go without them has every one)
 * @param tokenPictureSize     how many pixels the shorter side of a picture uploaded for a token is made at most, one
 *                             of {@link #TOKEN_PICTURE_SIZES}: the uploader's browser shrinks it, the server does not
 *                             (default 256, also for any other number)
 */
@With
@JsonIgnoreProperties(ignoreUnknown = true)
public record CampaignRules(Boolean playersMoveAnyPc, Boolean playersAddTokens, Boolean playersDraw,
                            Integer doorThickness, Boolean hitPointsEnabled, Boolean totalHpUsed,
                            Boolean hitLocationsUsed, Boolean locationsReduceTotal, Boolean armorEnabled,
                            Boolean trackExperience, StatModifierStyle statModifierStyle,
                            List<DerivedValue> derivedValues, List<UUID> tablesProjectIds,
                            Boolean hitRollsInLog, List<SheetField> fields, TokenSnap tokenSnap,
                            InitiativeRules initiative, Integer mediumWallThickness, Integer thickWallThickness,
                            UUID campaignImageId, TestRules tests, Distances distances, DiscordOptions discord,
                            List<Resource> resources, List<Rest> rests, Boolean safetyCard,
                            Boolean playersFrozen, Set<BoardTool> tools, Integer tokenPictureSize) {

    public static final int DEFAULT_DOOR_THICKNESS = 16;
    public static final int DEFAULT_MEDIUM_WALL_THICKNESS = 18;
    public static final int DEFAULT_THICK_WALL_THICKNESS = 30;
    /** The sizes pictures uploaded for tokens can be made, in pixels: those the Token maker makes tokens in. */
    public static final Set<Integer> TOKEN_PICTURE_SIZES = Set.of(128, 256, 512);
    public static final int DEFAULT_TOKEN_PICTURE_SIZE = 256;

    public static final CampaignRules DEFAULT = new CampaignRules(null, null, null, null, null, null, null, null, null,
            null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
            null, null);

    public CampaignRules {
        playersMoveAnyPc = playersMoveAnyPc == null || playersMoveAnyPc;
        playersAddTokens = playersAddTokens == null || playersAddTokens;
        playersDraw = playersDraw == null || playersDraw;
        doorThickness = doorThickness == null || doorThickness < 1 ? DEFAULT_DOOR_THICKNESS : doorThickness;
        hitPointsEnabled = Boolean.TRUE.equals(hitPointsEnabled);
        totalHpUsed = totalHpUsed == null || totalHpUsed;
        hitLocationsUsed = hitLocationsUsed == null || hitLocationsUsed;
        locationsReduceTotal = Boolean.TRUE.equals(locationsReduceTotal);
        armorEnabled = Boolean.TRUE.equals(armorEnabled);
        trackExperience = Boolean.TRUE.equals(trackExperience);
        statModifierStyle = statModifierStyle == null ? StatModifierStyle.CHEVRON : statModifierStyle;
        derivedValues = derivedValues == null ? List.of() : List.copyOf(derivedValues);
        tablesProjectIds = tablesProjectIds == null ? List.of() : List.copyOf(tablesProjectIds);
        hitRollsInLog = hitRollsInLog == null || hitRollsInLog;
        fields = fields == null ? List.of() : List.copyOf(fields);
        tokenSnap = tokenSnap == null ? TokenSnap.FREE : tokenSnap;
        mediumWallThickness = mediumWallThickness == null || mediumWallThickness < 1 ? DEFAULT_MEDIUM_WALL_THICKNESS
                : mediumWallThickness;
        thickWallThickness = thickWallThickness == null || thickWallThickness < 1 ? DEFAULT_THICK_WALL_THICKNESS
                : thickWallThickness;
        tests = tests == null ? TestRules.DEFAULT : tests;
        distances = distances == null ? Distances.DEFAULT : distances;
        discord = discord == null ? DiscordOptions.DEFAULT : discord;
        resources = resources == null ? List.of() : List.copyOf(resources);
        rests = rests == null || rests.isEmpty() ? Rest.DEFAULT : List.copyOf(rests);
        safetyCard = safetyCard == null || safetyCard;
        playersFrozen = Boolean.TRUE.equals(playersFrozen);
        tools = BoardTool.setOf(tools, BoardTool.WHEN_UNSAID);
        tokenPictureSize = tokenPictureSize == null || !TOKEN_PICTURE_SIZES.contains(tokenPictureSize)
                ? DEFAULT_TOKEN_PICTURE_SIZE : tokenPictureSize;
    }

    /** How the campaign's fights go on: its initiative rules, or the defaults while it does not use initiative. */
    public InitiativeRules initiativeOrDefault() {
        return initiative == null ? InitiativeRules.DEFAULT : initiative;
    }

    /** The campaign's resource with this id. */
    public Optional<Resource> resource(UUID id) {
        return resources.stream().filter(r -> r.id().equals(id)).findFirst();
    }

    /** The campaign's resource with this name, ignoring case and the spaces round it. */
    public Optional<Resource> resourceNamed(String name) {
        return resources.stream().filter(r -> r.name().equalsIgnoreCase(name.strip())).findFirst();
    }

    /** Whether the campaign has the tool. */
    public boolean has(BoardTool tool) {
        return tools.contains(tool);
    }

    /** The rules with the tools added; these same rules when it has them all already. */
    public CampaignRules withToolsOn(Set<BoardTool> on) {
        if (tools.containsAll(on)) {
            return this;
        }
        EnumSet<BoardTool> more = EnumSet.noneOf(BoardTool.class);
        more.addAll(tools);
        more.addAll(on);
        return withTools(more);
    }
}
