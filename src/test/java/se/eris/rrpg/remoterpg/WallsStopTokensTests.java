package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapTokenSnapCommand;
import se.eris.rrpg.remoterpg.dto.MapWallsStopCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Walls stop the tokens the players drag across them, on the maps whose GM says so (new maps do): the token stops at
 * the last spot before the first wall on its way, whatever walls the player knows of. The GM's own drags pass.
 */
@ApplicationTest
class WallsStopTokensTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    MapService maps;
    @Autowired
    FogService fog;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    /** The player's PC, in the middle of the second square of the second row. */
    UUID pc;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Walls", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
        maps.setTokenSnap(gm, sessionId, mapId, new MapTokenSnapCommand(TokenSnap.GRID));
        pc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 105, 105,
                "#ff0000", player.participantId(), null)).token().id();
    }

    /** A wall, door or window down the board at x = 210, the right edge of the third column of squares. */
    private UUID wallAt210(WallKind kind) {
        return wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(210, 0, 210, 700, kind)).getFirst().wall()
                .id();
    }

    private TokenDto dropped(ParticipantPrincipal who, double x, double y) {
        return tokenCommands.moveToken(who, sessionId, mapId, Dtos.moveToken(pc, x, y, true)).token();
    }

    private MapBoardDto mapOf(ParticipantPrincipal who) {
        AwaitFog.done(fog);
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void aNewMapHasWallsStopTheTokens() {
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        assertThat(mapOf(player).wallsStopTokens()).isTrue();
        assertThat(board(snapshots, gm, sessionId).maps()).filteredOn(m -> m.id().equals(cellar)).singleElement()
                .extracting(MapBoardDto::wallsStopTokens).isEqualTo(true);
    }

    @Test
    void aPlayersTokenStopsInTheLastSquareBeforeTheWall() {
        wallAt210(WallKind.WALL);

        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x, TokenDto::y).containsExactly(175.0, 105.0);
        // Stopped, it stays there: no step of a later drag starts from beyond the wall.
        assertThat(mapOf(gm).tokens()).filteredOn(t -> t.id().equals(pc)).singleElement()
                .extracting(TokenDto::x).isEqualTo(175.0);
    }

    @Test
    void theGmDragsTokensThroughWalls() {
        wallAt210(WallKind.WALL);

        assertThat(dropped(gm, 385, 105)).extracting(TokenDto::x).isEqualTo(385.0);
    }

    @Test
    void aClosedDoorStopsTheToken_andOnceOpenedLetsItThrough() {
        UUID door = wallAt210(WallKind.DOOR);
        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x).isEqualTo(175.0);

        wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(door));

        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x).isEqualTo(385.0);
    }

    @Test
    void aWallThePlayerHasNotSeenStopsTheTokenToo() {
        tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(pc, 1));
        maps.updateFogSettings(gm, sessionId, mapId, new FogSettings(true, false));
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(1050, 0, 1050, 700, WallKind.WALL));
        assertThat(mapOf(player).walls()).isEmpty();

        assertThat(dropped(player, 1225, 105)).extracting(TokenDto::x).isEqualTo(1015.0);
    }

    @Test
    void theStepsOfADragAreRelayedWhereThePlayerHasThem_onlyTheDropStops() {
        wallAt210(WallKind.WALL);

        BoardEvent step = tokenCommands.moveToken(player, sessionId, mapId, Dtos.moveToken(pc, 300, 105, false));

        assertThat(step.token().x()).isEqualTo(300.0);
    }

    @Test
    void onAMapWithoutTheOption_theTokenGoesThroughWalls() {
        wallAt210(WallKind.WALL);

        BoardEvent event = maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(false));

        assertThat(event.map().wallsStopTokens()).isFalse();
        assertThat(mapOf(player).wallsStopTokens()).isFalse();
        assertThat(dropped(player, 385, 105)).extracting(TokenDto::x).isEqualTo(385.0);
    }

    @Test
    void onlyTheGmSetsWhetherWallsStopTokens_andSaysWhich() {
        refused(() -> maps.setWallsStopTokens(player, sessionId, mapId, new MapWallsStopCommand(false)),
                HttpStatus.FORBIDDEN, "game master");
        refused(() -> maps.setWallsStopTokens(gm, sessionId, mapId, new MapWallsStopCommand(null)),
                HttpStatus.BAD_REQUEST, "Whether walls stop tokens is required");
        refused(() -> maps.setWallsStopTokens(gm, sessionId, mapId, null), HttpStatus.BAD_REQUEST,
                "Whether walls stop tokens is required");
        assertThat(mapOf(gm).wallsStopTokens()).isTrue();
    }
}
