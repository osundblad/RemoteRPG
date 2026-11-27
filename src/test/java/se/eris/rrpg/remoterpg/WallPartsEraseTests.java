package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Part;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand.Span;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** A sweep of the wall part eraser takes out only the stretches it went over. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class WallPartsEraseTests {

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

    private UUID wall(double x1, double y1, double x2, double y2, WallKind kind) {
        return wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(x1, y1, x2, y2, kind, "#654321")).wall().id();
    }

    private List<WallDto> walls() {
        return snapshots.snapshot(gm, sessionId).maps().getFirst().walls();
    }

    private List<BoardEvent> erase(ParticipantPrincipal actor, Part... parts) {
        return wallCommands.eraseWallParts(actor, sessionId, mapId, new EraseWallPartsCommand(List.of(parts)));
    }

    private static Part part(UUID wall, Span... spans) {
        return new Part(wall, List.of(spans));
    }

    private void refused(String message, Part... parts) {
        List<WallDto> before = walls();
        assertThatThrownBy(() -> erase(gm, parts)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400").hasMessageContaining(message);
        assertThat(walls()).isEqualTo(before);
    }

    @Test
    void severalStretchesOfOneWallLeaveWhatIsBetweenThemInItsColor() {
        UUID wall = wall(0, 0, 700, 0, WallKind.WALL);

        // In any order, and overlapping.
        List<BoardEvent> events = erase(gm, part(wall, new Span(0.7, 0.8), new Span(0.1, 0.3), new Span(0.2, 0.4)));

        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.WALL_REMOVED,
                EventType.WALL_ADDED, EventType.WALL_ADDED, EventType.WALL_ADDED);
        assertThat(walls()).extracting(WallDto::x1, WallDto::x2, WallDto::kind, WallDto::color)
                .containsExactlyInAnyOrder(
                        tuple(0.0, 70.0, WallKind.WALL, "#654321"),
                        tuple(280.0, 490.0, WallKind.WALL, "#654321"),
                        tuple(560.0, 700.0, WallKind.WALL, "#654321"));
    }

    @Test
    void severalWallsAreErasedAtOnceAndOthersLeftAlone() {
        UUID across = wall(0, 70, 140, 70, WallKind.WALL);
        UUID down = wall(70, 0, 70, 140, WallKind.WALL);
        UUID other = wall(0, 280, 140, 280, WallKind.WALL);

        erase(gm, part(across, new Span(0, 0.5)), part(down, new Span(0, 1)));

        assertThat(walls()).extracting(WallDto::x1, WallDto::y1, WallDto::x2, WallDto::y2).containsExactlyInAnyOrder(
                tuple(70.0, 70.0, 140.0, 70.0), tuple(0.0, 280.0, 140.0, 280.0));
        assertThat(walls()).extracting(WallDto::id).contains(other);
    }

    @Test
    void piecesTooShortToBeAWallGoToo() {
        UUID wall = wall(0, 0, 100, 0, WallKind.WALL);

        erase(gm, part(wall, new Span(0.005, 0.5)));

        assertThat(walls()).extracting(WallDto::x1, WallDto::x2).containsExactly(tuple(50.0, 100.0));
    }

    @Test
    void aWallThatIsGoneIsPassedOver() {
        UUID wall = wall(0, 0, 100, 0, WallKind.WALL);

        assertThat(erase(gm, part(UUID.randomUUID(), new Span(0, 1)))).isEmpty();
        erase(gm, part(UUID.randomUUID(), new Span(0, 1)), part(wall, new Span(0, 0.5)));

        assertThat(walls()).extracting(WallDto::x1, WallDto::x2).containsExactly(tuple(50.0, 100.0));
    }

    @Test
    void onlyTheGmErases() {
        UUID wall = wall(0, 0, 100, 0, WallKind.WALL);

        assertThatThrownBy(() -> erase(player, part(wall, new Span(0, 1))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(walls()).hasSize(1);
    }

    @Nested
    class IsRefused {

        @ParameterizedTest
        @EnumSource(value = WallKind.class, names = "WALL", mode = EnumSource.Mode.EXCLUDE)
        void forDoorsAndWindowsErasingNothingElseEither(WallKind kind) {
            UUID wall = wall(0, 0, 100, 0, WallKind.WALL);
            UUID door = wall(100, 0, 170, 0, kind);

            refused("plain walls", part(wall, new Span(0, 1)), part(door, new Span(0, 0.5)));
        }

        @ParameterizedTest
        @CsvSource({"-0.1, 0.5", "0.5, 1.1", "0.5, 0.5", "0.6, 0.5", "NaN, 0.5", "0.5, NaN", "0, Infinity"})
        void forStretchesThatAreNotOfTheWall(double from, double to) {
            UUID wall = wall(0, 0, 100, 0, WallKind.WALL);

            refused("Invalid wall part", part(wall, new Span(from, to)));
        }

        @Test
        void withoutPartsOrWithIncompleteOnes() {
            UUID wall = wall(0, 0, 100, 0, WallKind.WALL);

            refused("required");
            refused("required", part(wall));
            refused("required", part(null, new Span(0, 1)));
            refused("required", new Part(wall, null));
            refused("Invalid", new Part(wall, Collections.singletonList(null)));
            assertThatThrownBy(() -> wallCommands.eraseWallParts(gm, sessionId, mapId,
                    new EraseWallPartsCommand(null))).hasMessageContaining("required");
        }

        @Test
        void forTheSameWallTwice() {
            UUID wall = wall(0, 0, 100, 0, WallKind.WALL);

            refused("once", part(wall, new Span(0, 0.2)), part(wall, new Span(0.5, 0.7)));
        }

        @Test
        void forTooMuchAtOnce() {
            UUID wall = wall(0, 0, 100, 0, WallKind.WALL);
            List<Part> parts = new ArrayList<>();
            for (int i = 0; i < 129; i++) {
                parts.add(part(UUID.randomUUID(), new Span(0, 1)));
            }

            refused("Too many walls", parts.toArray(Part[]::new));
            refused("Too many wall parts", new Part(wall, Collections.nCopies(1001, new Span(0, 1))));
        }
    }
}
