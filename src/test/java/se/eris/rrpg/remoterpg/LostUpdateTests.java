package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Two changes made at the same time both stay: one is not written over with what the other read before it was saved.
 * Each test holds a change open while the other is made, as two requests arriving together would.
 */
@ApplicationTest
class LostUpdateTests {

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    TurnTracker turnTracker;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    GameMapRepository maps;
    @Autowired
    TokenRepository tokens;
    @Autowired
    PlatformTransactionManager transactionManager;

    ParticipantPrincipal gm;
    UUID sessionId;
    /**
     * The threads the changes run on. Not the common pool: on a computer with two cores it has one thread, and a
     * change held open there would keep the other from ever starting.
     */
    ExecutorService threads;

    @AfterEach
    void stopThreads() {
        threads.shutdownNow();
    }

    @BeforeEach
    void setUp() {
        threads = Executors.newVirtualThreadPerTaskExecutor();
        TestCampaign made = TestCampaign.create(sessions, snapshots, "Busy table");
        sessionId = made.sessionId();
        gm = made.gm();
    }

    private TransactionTemplate transaction() {
        return new TransactionTemplate(transactionManager);
    }

    /**
     * A new join code (to stop a leaked invite) is not undone by a rename that read the campaign before it: the new
     * code waits for the rename, which holds the campaign's turn, and is made on the renamed campaign.
     */
    @Test
    void aNewJoinCodeIsNotUndoneByARenameThatReadTheOldOne() throws Exception {
        CountDownLatch read = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        CompletableFuture<Void> rename = heldOpen(
                () -> campaigns.findById(sessionId).orElseThrow().setName("Renamed"), read, finish);
        assertThat(read.await(10, TimeUnit.SECONDS)).isTrue();

        AtomicReference<Thread> waiting = new AtomicReference<>();
        Future<String> newCode = threads.submit(TurnWaits.noting(waiting,
                () -> sessions.newJoinCode(gm, null, sessionId)));
        TurnWaits.awaitWaitingForTurn(waiting);
        assertThat(newCode).as("waits for the rename").isNotDone();
        finish.countDown();
        rename.get(10, TimeUnit.SECONDS);
        String code = newCode.get(10, TimeUnit.SECONDS);

        GameSession saved = campaigns.findById(sessionId).orElseThrow();
        assertThat(saved.getName()).isEqualTo("Renamed");
        assertThat(saved.getJoinCode()).isEqualTo(code);
    }

    /**
     * Holds a change open in a transaction of its own on another thread: {@code change} runs once {@code started} is
     * counted down... and the transaction ends when {@code finish} is.
     */
    private CompletableFuture<Void> heldOpen(Runnable change, CountDownLatch started, CountDownLatch finish) {
        return CompletableFuture.runAsync(() -> transaction().executeWithoutResult(_ -> {
            change.run();
            started.countDown();
            try {
                assertThat(finish.await(10, TimeUnit.SECONDS)).isTrue();
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        }), threads);
    }

    /** The GM's settings and another change to the campaign's rules (a co-GM's, say) both stay. */
    @Test
    void twoChangesToTheRulesAtTheSameTimeBothStay() throws Exception {
        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        CompletableFuture<Void> first = heldOpen(() -> {
            GameSession session = campaigns.findById(sessionId).orElseThrow();
            session.setRules(session.getRules().withTrackExperience(true));
        }, locked, finish);
        assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();

        AtomicReference<Thread> waiting = new AtomicReference<>();
        Future<Void> second = threads.submit(TurnWaits.noting(waiting, () -> {
            boardSettings.updateSettings(gm, sessionId, Dtos.settings(false, false, true));
            return null;
        }));
        TurnWaits.awaitWaitingForTurn(waiting);
        assertThat(second).as("waits for the first change").isNotDone();
        finish.countDown();
        first.get(10, TimeUnit.SECONDS);
        second.get(10, TimeUnit.SECONDS);

        GameSession saved = campaigns.findById(sessionId).orElseThrow();
        assertThat(saved.getRules().trackExperience()).isTrue();
        assertThat(saved.getRules().playersDraw()).isTrue();
    }

    /** Two states put on one token at the same time (the GM's and its player's) are both on it. */
    @Test
    void twoStatesPutOnATokenAtTheSameTimeAreBothOnIt() throws Exception {
        UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
        GameMap map = maps.findById(mapId).orElseThrow();
        map.setStatesEnabled(true);
        maps.save(map);
        UUID orc = tokenCommands.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Orc", null, 35, 35,
                "#00ff00", null, null)).token().id();
        List<CampaignStateDto> states = board(snapshots, gm, sessionId).states();
        UUID stunned = states.getFirst().id();
        UUID prone = states.get(1).id();

        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        CompletableFuture<Void> first = heldOpen(() -> {
            Token token = tokens.findByIdAndMapId(orc, mapId).orElseThrow();
            token.getStates().add(new TokenState(stunned, null));
        }, locked, finish);
        assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();

        AtomicReference<Thread> waiting = new AtomicReference<>();
        Future<Void> second = threads.submit(TurnWaits.noting(waiting, () -> {
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(orc, prone, true, null));
            return null;
        }));
        TurnWaits.awaitWaitingForTurn(waiting);
        assertThat(second).as("waits for the first change").isNotDone();
        finish.countDown();
        first.get(10, TimeUnit.SECONDS);
        second.get(10, TimeUnit.SECONDS);

        List<UUID> on = transaction().execute(_ -> tokens.findById(orc).orElseThrow().getStates().stream()
                .map(TokenState::getStateId).toList());
        assertThat(on).containsExactlyInAnyOrder(stunned, prone);
    }
}
