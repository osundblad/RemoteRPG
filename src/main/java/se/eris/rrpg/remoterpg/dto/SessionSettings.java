package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.Distances;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.domain.TokenSnap;

import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * GM controlled rules of the whole campaign, as everybody gets them.
 *
 * @param tokenSnap           where tokens may be put down on the maps that have no placement of their own: anywhere,
 *                            on half squares or in the middle of squares (the campaign's from before each map had its
 *                            own)
 * @param initiative          how the fights decide who acts when; null while the campaign does not use initiative
 * @param mediumWallThickness how thick medium walls are drawn, in world pixels (thin ones are 5)
 * @param thickWallThickness  how thick thick walls are drawn, in world pixels
 * @param campaignImageId     the campaign's picture, shown on the home page of everybody in it (null: none)
 * @param tests               how the tests rolled from a sheet's skills and stats are rolled and judged
 * @param distances           how long a square is and how its diagonals count, as the ruler shows distances
 * @param safetyCard          everybody has the safety card on the board
 * @param time                the in-game time; the players get it without what it is now while they may not see it
 *                            ({@link #forPlayers})
 * @param playersFrozen       players can change nothing on the maps for now (see {@link CampaignRules#playersFrozen})
 * @param tools               the sections of the board the campaign has besides those it always has (see
 *                            {@link CampaignRules#tools})
 * @param tokenPictureSize    how many pixels the shorter side of a picture uploaded for a token is made at most (see
 *                            {@link CampaignRules#tokenPictureSize})
 */
public record SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw,
                              int doorThickness, TokenSnap tokenSnap, InitiativeRules initiative,
                              int mediumWallThickness, int thickWallThickness, UUID campaignImageId,
                              TestRules tests, Distances distances, boolean safetyCard, GameTime time,
                              boolean playersFrozen, Set<BoardTool> tools, int tokenPictureSize) {

    /** The default door thickness in world pixels when none is given. */
    public static final int DEFAULT_DOOR_THICKNESS = 16;

    /**
     * The settings with the default wall thicknesses, the safety card, no in-game time, players not frozen and every
     * tool.
     */
    public SessionSettings(boolean playersMoveAnyPc, boolean playersAddTokens, boolean playersDraw,
                           int doorThickness, TokenSnap tokenSnap, InitiativeRules initiative) {
        this(playersMoveAnyPc, playersAddTokens, playersDraw, doorThickness, tokenSnap, initiative, 0, 0, null, null,
                null, true, null, false, null, 0);
    }

    /**
     * A client (or an older message) that omits the door thickness gets the default rather than a zero, and one that
     * omits the token snap places tokens freely.
     */
    public SessionSettings {
        if (doorThickness <= 0) {
            doorThickness = DEFAULT_DOOR_THICKNESS;
        }
        if (tokenSnap == null) {
            tokenSnap = TokenSnap.FREE;
        }
        if (mediumWallThickness <= 0) {
            mediumWallThickness = CampaignRules.DEFAULT_MEDIUM_WALL_THICKNESS;
        }
        if (thickWallThickness <= 0) {
            thickWallThickness = CampaignRules.DEFAULT_THICK_WALL_THICKNESS;
        }
        if (tests == null) {
            tests = TestRules.DEFAULT;
        }
        if (distances == null) {
            distances = Distances.DEFAULT;
        }
        if (time == null) {
            time = GameTime.DEFAULT;
        }
        tools = BoardTool.setOf(tools, BoardTool.WHEN_UNSAID);
        if (tokenPictureSize <= 0) {
            tokenPictureSize = CampaignRules.DEFAULT_TOKEN_PICTURE_SIZE;
        }
    }

    /** The settings as the players get them: the in-game time without what it is now while they may not see it. */
    public @NonNull SessionSettings forPlayers() {
        GameTime shown = time.forPlayers();
        return shown == time ? this : new SessionSettings(playersMoveAnyPc, playersAddTokens, playersDraw,
                doorThickness, tokenSnap, initiative, mediumWallThickness, thickWallThickness, campaignImageId, tests,
                distances, safetyCard, shown, playersFrozen, tools, tokenPictureSize);
    }

    /**
     * Deserialization entry point: a message that leaves out the door thickness, the token snap, the safety card, the
     * in-game time, the players' freeze, the tools or the size of token pictures (an older client) is accepted and falls back to the defaults,
     * instead of being rejected for a missing value; a tool of no known name is left out.
     */
    @JsonCreator
    public static @NonNull SessionSettings of(@JsonProperty("playersMoveAnyPc") boolean playersMoveAnyPc,
                                              @JsonProperty("playersAddTokens") boolean playersAddTokens,
                                              @JsonProperty("playersDraw") boolean playersDraw,
                                              @JsonProperty("doorThickness") Integer doorThickness,
                                              @JsonProperty("tokenSnap") TokenSnap tokenSnap,
                                              @JsonProperty("initiative") InitiativeRules initiative,
                                              @JsonProperty("mediumWallThickness") Integer mediumWallThickness,
                                              @JsonProperty("thickWallThickness") Integer thickWallThickness,
                                              @JsonProperty("campaignImageId") UUID campaignImageId,
                                              @JsonProperty("tests") TestRules tests,
                                              @JsonProperty("distances") Distances distances,
                                              @JsonProperty("safetyCard") Boolean safetyCard,
                                              @JsonProperty("time") GameTime time,
                                              @JsonProperty("playersFrozen") Boolean playersFrozen,
                                              @JsonProperty("tools") List<String> tools,
                                              @JsonProperty("tokenPictureSize") Integer tokenPictureSize) {
        return new SessionSettings(playersMoveAnyPc, playersAddTokens, playersDraw,
                doorThickness == null ? DEFAULT_DOOR_THICKNESS : doorThickness, tokenSnap, initiative,
                mediumWallThickness == null ? 0 : mediumWallThickness,
                thickWallThickness == null ? 0 : thickWallThickness, campaignImageId, tests, distances,
                safetyCard == null || safetyCard, time, Boolean.TRUE.equals(playersFrozen), BoardTool.named(tools),
                tokenPictureSize == null ? 0 : tokenPictureSize);
    }
}
