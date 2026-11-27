package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand.WallSegment;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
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
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** Several wall segments in one command, as a circle wall sends them. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Walls", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
    }

    private List<WallDto> walls() {
        return snapshots.snapshot(gm, sessionId).maps().getFirst().walls();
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
    void wallsAreAlwaysSolid() {
        assertThatThrownBy(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(square(), WallKind.WALL, "#abcdef80")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Wall color");
        assertThat(walls()).isEmpty();
    }

    @Test
    void onlyTheGmAddsWalls() {
        assertThatThrownBy(() -> wallCommands.addWalls(player, sessionId, mapId,
                new AddWallsCommand(square(), WallKind.WALL, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(walls()).isEmpty();
    }

    @Test
    void oneBadSegmentRejectsThemAll() {
        List<WallSegment> segments = new ArrayList<>(square());
        segments.add(Dtos.wallSegment(10, 10, 10.5, 10));

        assertThatThrownBy(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(segments, WallKind.WALL, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("too short");
        assertThat(walls()).isEmpty();
    }

    @Test
    void rejectsEmptyAndOversizedCommands() {
        assertThatThrownBy(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(List.of(), WallKind.WALL, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("required");

        List<WallSegment> many = new ArrayList<>();
        for (int i = 0; i < 129; i++) {
            many.add(Dtos.wallSegment(i * 10, 0, i * 10 + 5, 0));
        }
        assertThatThrownBy(() -> wallCommands.addWalls(gm, sessionId, mapId,
                new AddWallsCommand(many, WallKind.WALL, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("at once");
        assertThat(walls()).isEmpty();
    }
}
