package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Shift+erase takes out only the stretch of a wall between the walls crossing it. */
@ApplicationTest
class WallPieceEraseTests {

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

    private UUID wall(double x1, double y1, double x2, double y2, WallKind kind) {
        return wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(x1, y1, x2, y2, kind, "#654321")).getFirst().wall().id();
    }

    private List<WallDto> walls() {
        return board(snapshots, gm, sessionId).maps().getFirst().walls();
    }

    @Test
    void erasingOneArmOfACrossKeepsTheOtherThree() {
        UUID across = wall(0, 210, 420, 210, WallKind.WALL);
        UUID down = wall(210, 0, 210, 420, WallKind.WALL);

        List<BoardEvent> events = wallCommands.eraseWallPiece(gm, sessionId, mapId, Dtos.eraseWallPiece(across, 300, 212));

        assertThat(events).extracting(BoardEvent::type)
                .containsExactly(EventType.WALL_REMOVED, EventType.WALL_ADDED);
        assertThat(walls()).extracting(WallDto::x1, WallDto::y1, WallDto::x2, WallDto::y2, WallDto::kind, WallDto::color)
                .containsExactlyInAnyOrder(
                        tuple(210.0, 0.0, 210.0, 420.0, WallKind.WALL, "#654321"),
                        tuple(0.0, 210.0, 210.0, 210.0, WallKind.WALL, "#654321"));
        assertThat(walls()).extracting(WallDto::id).contains(down).doesNotContain(across);
    }

    @Test
    void erasingTheMiddleKeepsBothEnds() {
        UUID wall = wall(0, 0, 700, 0, WallKind.WALL);
        wall(140, -70, 140, 70, WallKind.WALL);
        wall(560, 0, 560, 140, WallKind.WALL); // a T-junction cuts too

        wallCommands.eraseWallPiece(gm, sessionId, mapId, Dtos.eraseWallPiece(wall, 350, 0));

        assertThat(walls()).filteredOn(w -> w.y1() == 0 && w.y2() == 0)
                .extracting(WallDto::x1, WallDto::x2)
                .containsExactlyInAnyOrder(tuple(0.0, 140.0), tuple(560.0, 700.0));
    }

    @Test
    void aWallNobodyCrossesGoesWhole() {
        UUID wall = wall(0, 0, 700, 0, WallKind.WALL);

        List<BoardEvent> events = wallCommands.eraseWallPiece(gm, sessionId, mapId, Dtos.eraseWallPiece(wall, 10, 0));

        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.WALL_REMOVED);
        assertThat(walls()).isEmpty();
    }

    @Test
    void doorsAndWindowsAreNotErasedInPieces() {
        UUID door = wall(0, 0, 70, 0, WallKind.DOOR);
        wall(35, -35, 35, 35, WallKind.WALL);

        refused(() -> wallCommands.eraseWallPiece(gm, sessionId, mapId, Dtos.eraseWallPiece(door, 10, 0)),
                HttpStatus.BAD_REQUEST, "plain walls");
        assertThat(walls()).hasSize(2);
    }

    @Test
    void aDoorPlacedInAWallTakesItsPlace_andOnlyTheGmErasesWhatIsLeft() {
        wall(0, 0, 420, 0, WallKind.WALL);
        wall(175, 0, 245, 0, WallKind.DOOR);
        assertThat(walls()).extracting(WallDto::x1, WallDto::x2, WallDto::kind).containsExactlyInAnyOrder(
                tuple(175.0, 245.0, WallKind.DOOR),
                tuple(0.0, 175.0, WallKind.WALL),
                tuple(245.0, 420.0, WallKind.WALL));
        UUID left = walls().stream().filter(w -> w.kind() == WallKind.WALL && w.x1() == 0).findFirst()
                .orElseThrow().id();

        refused(() -> wallCommands.eraseWallPiece(player, sessionId, mapId, Dtos.eraseWallPiece(left, 10, 0)),
                HttpStatus.FORBIDDEN, "Only the game master");

        wallCommands.eraseWallPiece(gm, sessionId, mapId, Dtos.eraseWallPiece(left, 100, 0));
        assertThat(walls()).extracting(WallDto::x1, WallDto::x2, WallDto::kind).containsExactlyInAnyOrder(
                tuple(175.0, 245.0, WallKind.DOOR),
                tuple(245.0, 420.0, WallKind.WALL));
    }
}
