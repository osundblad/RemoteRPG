package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.domain.WallCap;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.WallThickness;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Part;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Span;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** How a wall's free ends are drawn: flat at its end (butt), round, or flat half its width past it (square). */
@ApplicationTest
class WallCapTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    UndoService undoService;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Walls", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
    }

    private List<WallDto> walls() {
        return board(snapshots, gm, sessionId).maps().getFirst().walls();
    }

    private UUID wall(double x1, double x2, WallCap cap) {
        return wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(x1, 0, x2, 0, WallKind.WALL, null, null,
                null, WallThickness.MEDIUM, cap)).getFirst().wall().id();
    }

    @Test
    void aWallEndsAsTheGmChose_roundWhenNothingIsSaid() {
        BoardEvent event = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 70, 0,
                WallKind.WALL, null, null, null, WallThickness.THICK, WallCap.BUTT)).getFirst();
        wallCommands.addWall(gm, sessionId, mapId, Dtos.addWall(0, 70, 70, 70, WallKind.WALL));
        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 140, 70, 140, WallKind.WALL, null, null,
                null, WallThickness.MEDIUM));

        assertThat(event.wall().cap()).isEqualTo(WallCap.BUTT);
        assertThat(walls()).extracting(WallDto::y1, WallDto::thickness, WallDto::cap).containsExactlyInAnyOrder(
                tuple(0.0, WallThickness.THICK, WallCap.BUTT), tuple(70.0, WallThickness.THIN, WallCap.ROUND),
                tuple(140.0, WallThickness.MEDIUM, WallCap.ROUND));
    }

    @Test
    void severalSegmentsAtOnceAllEndAlike() {
        wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(
                List.of(Dtos.wallSegment(0, 0, 70, 0), Dtos.wallSegment(70, 0, 70, 70)), WallKind.WALL, null,
                WallThickness.THICK, WallCap.SQUARE));
        wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(
                List.of(Dtos.wallSegment(0, 140, 70, 140)), WallKind.WALL, null, WallThickness.THICK));

        assertThat(walls()).extracting(WallDto::x1, WallDto::y1, WallDto::cap).containsExactlyInAnyOrder(
                tuple(0.0, 0.0, WallCap.SQUARE), tuple(70.0, 0.0, WallCap.SQUARE), tuple(0.0, 140.0, WallCap.ROUND));
    }

    @Test
    void whatIsLeftOfAWallWhenPartsAreErasedEndsAlike() {
        UUID square = wall(0, 700, WallCap.SQUARE);

        wallCommands.eraseWallParts(gm, sessionId, mapId,
                Dtos.eraseWallParts(List.of(new Part(square, List.of(new Span(0.4, 0.6))))));

        assertThat(walls()).extracting(WallDto::x1, WallDto::x2, WallDto::cap).containsExactlyInAnyOrder(
                tuple(0.0, 280.0, WallCap.SQUARE), tuple(420.0, 700.0, WallCap.SQUARE));
    }

    @Test
    void aDoorCuttingAWallLeavesItsPiecesEndingAlike_andUndoPutsTheWallBackAsItWas() {
        UUID butt = wall(0, 700, WallCap.BUTT);
        UUID door = UUID.randomUUID();
        UUID undoId = UUID.randomUUID();

        wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(280, 0, 350, 0, WallKind.DOOR, null, door,
                undoId));

        assertThat(walls()).filteredOn(w -> w.kind() == WallKind.WALL).extracting(WallDto::cap)
                .containsOnly(WallCap.BUTT).hasSize(2);
        wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(door, null));
        undoService.restore(gm, sessionId, new RestoreCommand(undoId));
        assertThat(walls()).extracting(WallDto::id, WallDto::cap).containsExactly(tuple(butt, WallCap.BUTT));
    }

    @Test
    void aSecretDoorShownAsAWallKeepsItsEnds_andAPartOfAWallToo() {
        WallDto secret = new WallDto(UUID.randomUUID(), 0, 0, 70, 0, WallKind.SECRET_DOOR, false, false, null,
                WallThickness.THICK, WallCap.SQUARE);

        assertThat(secret.asPlainWall().kind()).isEqualTo(WallKind.WALL);
        assertThat(secret.asPlainWall().cap()).isEqualTo(WallCap.SQUARE);
        assertThat(secret.seen(List.of(new WallDto.Stretch(0, 0.25, 0.5))).cap()).isEqualTo(WallCap.SQUARE);
        // Without ends, round.
        assertThat(new WallDto(UUID.randomUUID(), 0, 0, 70, 0, WallKind.WALL, false, false, null, null, null).cap())
                .isEqualTo(WallCap.ROUND);
    }
}
