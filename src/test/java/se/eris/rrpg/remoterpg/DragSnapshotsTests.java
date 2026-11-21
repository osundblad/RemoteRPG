package se.eris.rrpg.remoterpg;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The positions of a drag under way are relayed without the database once its first one was checked: no statement,
 * no connection, also for sending them to the players. What changes about the item meanwhile still shows.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class DragSnapshotsTests {

    @Autowired
    SessionService sessions;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    DragSnapshots drags;
    @Autowired
    BoardEventPublisher publisher;
    @Autowired
    FogService fog;
    @Autowired
    TokenRepository tokens;
    @Autowired
    EntityManagerFactory factory;

    ParticipantPrincipal gm;
    ParticipantPrincipal alice;
    ParticipantPrincipal bob;
    UUID sessionId;
    UUID mapId;
    UUID pc;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Dragging", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        alice = player(info.joinCode(), "Alice");
        bob = player(info.joinCode(), "Bob");
        pc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", null, 100, 100, "#ff0000", alice.participantId(), null))
                .token().id();
    }

    private ParticipantPrincipal player(String joinCode, String name) {
        SessionInfo joined = sessions.join(new JoinSessionRequest(joinCode, name, null)).info();
        return new ParticipantPrincipal(joined.participantId(), sessionId, Role.PLAYER);
    }

    private Statistics statistics() {
        return factory.unwrap(SessionFactory.class).getStatistics();
    }

    /** Runs the steps, giving how many statements were prepared and connections taken meanwhile. */
    private long[] work(Runnable steps) {
        // What the players may see is known before the drag, as on a board in play.
        fog.context(mapId);
        fog.stateTurnsHidden(mapId);
        statistics().clear();
        steps.run();
        return new long[]{statistics().getPrepareStatementCount(), statistics().getConnectCount()};
    }

    private MoveTokenCommand step(double x) {
        return new MoveTokenCommand(pc, x, 100, null, false);
    }

    @Test
    void aTokensDragIsRelayedWithoutTheDatabase_afterItsFirstPosition() {
        publisher.publish(sessionId, tokenCommands.moveToken(alice, sessionId, mapId, step(110)));
        List<BoardEvent> relayed = new ArrayList<>();

        long[] work = work(() -> {
            for (int i = 2; i <= 6; i++) {
                BoardEvent event = drags.relayToken(alice, sessionId, mapId, step(100 + 10 * i));
                relayed.add(event);
                publisher.publish(sessionId, event);
            }
        });

        assertThat(work).containsExactly(0, 0);
        assertThat(relayed).doesNotContainNull();
        assertThat(relayed.getLast().token()).satisfies(token -> {
            assertThat(token.x()).isEqualTo(160);
            assertThat(token.label()).isEqualTo("Alice");
            assertThat(token.type()).isEqualTo(TokenType.PC);
        });
        assertThat(relayed).allSatisfy(event -> assertThat(event.settled()).isFalse());

        // Where it ends is stored as before, and the next drag starts over.
        publisher.publish(sessionId, tokenCommands.moveToken(alice, sessionId, mapId,
                new MoveTokenCommand(pc, 170, 100, null, true)));
        assertThat(tokens.findById(pc).orElseThrow().getX()).isEqualTo(170);
        assertThat(drags.relayToken(alice, sessionId, mapId, step(180))).isNull();
    }

    @Test
    void anObjectsAndANotesDragsAreRelayedWithoutTheDatabase_too() {
        UUID crate = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Crate", null, 300, 300, 1, 1, false, null, null)).object().id();
        objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(crate, "Crate", null, 1, 1, true,
                true, false, false, null, null, null, null, null, null));
        UUID note = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(note, "Clue", 70, 70));
        objectCommands.moveObject(alice, sessionId, mapId, new MoveObjectCommand(crate, 310, 300, 0, false));
        noteCommands.moveNote(gm, sessionId, mapId, new MoveNoteCommand(note, 80, 70, false));
        List<BoardEvent> relayed = new ArrayList<>();

        long[] work = work(() -> {
            BoardEvent object = drags.relayObject(alice, sessionId, mapId,
                    new MoveObjectCommand(crate, 320, 300, 90, false));
            BoardEvent booklet = drags.relayNote(gm, sessionId, mapId, new MoveNoteCommand(note, 90, 70, false));
            relayed.add(object);
            relayed.add(booklet);
            publisher.publish(sessionId, object);
            publisher.publish(sessionId, booklet);
        });

        assertThat(work).containsExactly(0, 0);
        assertThat(relayed.getFirst().object()).satisfies(object -> {
            assertThat(object.x()).isEqualTo(320);
            assertThat(object.rotation()).isEqualTo(90);
            assertThat(object.name()).isEqualTo("Crate");
        });
        assertThat(relayed.getLast().note()).satisfies(n -> {
            assertThat(n.x()).isEqualTo(90);
            assertThat(n.title()).isEqualTo("Clue");
        });
    }

    @Test
    void whatChangesAboutTheItemDuringTheDragShowsInItsNextPosition() {
        publisher.publish(sessionId, tokenCommands.moveToken(alice, sessionId, mapId, step(110)));

        publisher.publish(sessionId, tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(pc, "Alicia", "#ff0000", null)));

        // The change is sent: the next position is checked and built again.
        assertThat(drags.relayToken(alice, sessionId, mapId, step(120))).isNull();
        BoardEvent checked = tokenCommands.moveToken(alice, sessionId, mapId, step(120));
        assertThat(checked.token().label()).isEqualTo("Alicia");
        assertThat(drags.relayToken(alice, sessionId, mapId, step(130)).token().label()).isEqualTo("Alicia");
    }

    @Test
    void lockingAnObjectStopsADragOfItThatIsUnderWay() {
        UUID crate = objectCommands.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Crate", null, 300, 300, 1, 1, false, null, null)).object().id();
        publisher.publish(sessionId, objectCommands.moveObject(gm, sessionId, mapId,
                new MoveObjectCommand(crate, 310, 300, 0, false)).getFirst());

        objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(crate, "Crate", null, 1, 1, false,
                false, false, false, null, null, null, null, null, true)).forEach(e -> publisher.publish(sessionId, e));

        MoveObjectCommand next = new MoveObjectCommand(crate, 320, 300, 0, false);
        assertThat(drags.relayObject(gm, sessionId, mapId, next)).isNull();
        assertThatThrownBy(() -> objectCommands.moveObject(gm, sessionId, mapId, next))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("locked");
    }

    @Test
    void aDragIsRelayedOnlyForWhoeverStartedIt_onTheMapItStartedOn() {
        UUID goblin = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", null, 300, 100, "#00ff00", null, null)).token().id();
        MoveTokenCommand gmStep = new MoveTokenCommand(goblin, 310, 100, null, false);
        publisher.publish(sessionId, tokenCommands.moveToken(gm, sessionId, mapId, gmStep));

        // A player riding on the GM's drag of an NPC is checked, and refused, as any player's move is.
        MoveTokenCommand bobStep = new MoveTokenCommand(goblin, 320, 100, null, false);
        assertThat(drags.relayToken(bob, sessionId, mapId, bobStep)).isNull();
        assertThatThrownBy(() -> tokenCommands.moveToken(bob, sessionId, mapId, bobStep))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(drags.relayToken(gm, sessionId, UUID.randomUUID(), gmStep)).isNull();
        assertThat(drags.relayToken(gm, sessionId, mapId, gmStep)).isNotNull();
    }
}
