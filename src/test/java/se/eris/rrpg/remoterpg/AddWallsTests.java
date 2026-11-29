package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand.WallSegment;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Several wall segments in one command, as a circle wall sends them. */
@ApplicationTest
class AddWallsTests {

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

    private static List<WallSegment> square() {
        return List.of(Dtos.wallSegment(0, 0, 70, 0), Dtos.wallSegment(70, 0, 70, 70),
                Dtos.wallSegment(70, 70, 0, 70), Dtos.wallSegment(0, 70, 0, 0));
    }

    @Test
    void addsEverySegmentWithOneEventEach() {
        List<BoardEvent> events = wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(square(), WallKind.WALL, "#ABCDEF"));

        assertThat(events).extracting(BoardEvent::type).containsOnly(EventType.WALL_ADDED).hasSize(4);
        assertThat(walls()).extracting(WallDto::x1, WallDto::y1, WallDto::x2, WallDto::y2, WallDto::color)
                .containsExactlyInAnyOrder(
                        tuple(0.0, 0.0, 70.0, 0.0, "#abcdef"),
                        tuple(70.0, 0.0, 70.0, 70.0, "#abcdef"),
                        tuple(70.0, 70.0, 0.0, 70.0, "#abcdef"),
                        tuple(0.0, 70.0, 0.0, 0.0, "#abcdef"));
    }

    @Test
    void wallsMayBeSeeThrough_downToNotDrawnAtAll() {
        wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(square(), WallKind.WALL, "#ABCDEF80"));
        wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(square(), WallKind.WALL, "#00000000"));

        assertThat(walls()).extracting(WallDto::color).containsOnly("#abcdef80", "#00000000");
        refused(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(square(), WallKind.WALL, "#abcdef8")), HttpStatus.BAD_REQUEST,
                "Wall color must be a hex value like #aabbcc or #aabbcc80");
    }

    @Test
    void onlyTheGmAddsWalls() {
        refused(() -> wallCommands.addWalls(player, sessionId, mapId,
                new AddWallsCommand(square(), WallKind.WALL, null)), HttpStatus.FORBIDDEN, "Only the game master");
        assertThat(walls()).isEmpty();
    }

    @Test
    void oneBadSegmentRejectsThemAll() {
        List<WallSegment> segments = new ArrayList<>(square());
        segments.add(Dtos.wallSegment(10, 10, 10.5, 10));

        refused(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(segments, WallKind.WALL, null)), HttpStatus.BAD_REQUEST, "too short");
        assertThat(walls()).isEmpty();
    }

    @Test
    void rejectsEmptyAndOversizedCommands() {
        refused(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(List.of(), WallKind.WALL, null)), HttpStatus.BAD_REQUEST, "required");

        List<WallSegment> many = new ArrayList<>();
        for (int i = 0; i < 129; i++) {
            many.add(Dtos.wallSegment(i * 10, 0, i * 10 + 5, 0));
        }
        refused(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(many, WallKind.WALL, null)), HttpStatus.BAD_REQUEST, "at once");
        assertThat(walls()).isEmpty();
    }
}
