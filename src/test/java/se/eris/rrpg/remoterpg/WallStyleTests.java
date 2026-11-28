package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.StyleWallsCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Walls already drawn made thinner or thicker, given other ends or another color, with the wall select tool. */
@ApplicationTest
class WallStyleTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    WallCommands wallCommands;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Walls", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
        player = campaign.player();
    }

    private List<WallDto> walls() {
        return board(snapshots, gm, sessionId).maps().getFirst().walls();
    }

    private UUID wall(double y, WallKind kind, String color) {
        return wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, y, 140, y, kind, color, null))
                .getFirst().wall().id();
    }

    @Test
    void theGmChangesTheThicknessEndsAndColorOfWallsDrawn_leavingWhatIsNotGivenAsItIs() {
        UUID first = wall(0, WallKind.WALL, "#111111");
        UUID second = wall(70, WallKind.WALL, "#222222");
        UUID other = wall(140, WallKind.WALL, "#333333");

        List<BoardEvent> events = wallCommands.styleWalls(gm, sessionId, mapId,
                new StyleWallsCommand(List.of(first, second), WallThickness.THICK, WallCap.BUTT, null));

        assertThat(events).extracting(BoardEvent::type).containsOnly(EventType.WALL_UPDATED).hasSize(2);
        assertThat(walls()).extracting(WallDto::id, WallDto::thickness, WallDto::cap, WallDto::color)
                .containsExactlyInAnyOrder(
                        tuple(first, WallThickness.THICK, WallCap.BUTT, "#111111"),
                        tuple(second, WallThickness.THICK, WallCap.BUTT, "#222222"),
                        tuple(other, WallThickness.THIN, WallCap.ROUND, "#333333"));

        wallCommands.styleWalls(gm, sessionId, mapId, new StyleWallsCommand(List.of(second), null, null, "#ABCDEF"));
        assertThat(walls()).filteredOn(w -> w.id().equals(second))
                .extracting(WallDto::thickness, WallDto::cap, WallDto::color)
                .containsExactly(tuple(WallThickness.THICK, WallCap.BUTT, "#abcdef"));
    }

    @Test
    void doorsAndWindowsTakeAColorToo_andAnEmptyColorIsTheDefaultLookAgain() {
        UUID door = wall(0, WallKind.DOOR, "#8b8680");

        wallCommands.styleWalls(gm, sessionId, mapId, new StyleWallsCommand(List.of(door), null, null, "#123456"));
        assertThat(walls()).extracting(WallDto::kind, WallDto::color).containsExactly(tuple(WallKind.DOOR, "#123456"));

        wallCommands.styleWalls(gm, sessionId, mapId, new StyleWallsCommand(List.of(door), null, null, ""));
        assertThat(walls()).extracting(WallDto::color).containsExactly((String) null);
    }

    @Test
    void allOrNone_andOnlyTheGm() {
        UUID first = wall(0, WallKind.WALL, "#111111");
        UUID second = wall(70, WallKind.WALL, "#222222");

        refused(() -> wallCommands.styleWalls(gm, sessionId, mapId,
                new StyleWallsCommand(List.of(first, UUID.randomUUID()), WallThickness.THICK, null, null)),
                HttpStatus.NOT_FOUND, "Wall not found");
        refused(() -> wallCommands.styleWalls(gm, sessionId, mapId,
                new StyleWallsCommand(List.of(first, second), null, null, "red")), HttpStatus.BAD_REQUEST, "Wall color");
        assertThat(walls()).extracting(WallDto::thickness, WallDto::color).containsExactlyInAnyOrder(
                tuple(WallThickness.THIN, "#111111"), tuple(WallThickness.THIN, "#222222"));

        refused(() -> wallCommands.styleWalls(player, sessionId, mapId,
                new StyleWallsCommand(List.of(first), WallThickness.THICK, null, null)), HttpStatus.FORBIDDEN,
                "game master");
    }

    @Test
    void aListOfWallsIsRequired_eachOnce_andNotTooMany() {
        UUID first = wall(0, WallKind.WALL, null);
        refused(() -> wallCommands.styleWalls(gm, sessionId, mapId,
                new StyleWallsCommand(List.of(), WallThickness.THICK, null, null)), HttpStatus.BAD_REQUEST,
                "Walls are required");
        refused(() -> wallCommands.styleWalls(gm, sessionId, mapId,
                new StyleWallsCommand(null, WallThickness.THICK, null, null)), HttpStatus.BAD_REQUEST,
                "Walls are required");
        refused(() -> wallCommands.styleWalls(gm, sessionId, mapId,
                new StyleWallsCommand(List.of(first, first), WallThickness.THICK, null, null)),
                HttpStatus.BAD_REQUEST, "Each wall can be listed once");
        refused(() -> wallCommands.styleWalls(gm, sessionId, mapId,
                new StyleWallsCommand(Collections.nCopies(129, first), WallThickness.THICK, null, null)),
                HttpStatus.BAD_REQUEST, "Too many walls at once");
    }
}
