package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * A server that stops while the database is away, and the next one: what the first could not write the second puts back,
 * unless the database has something else of the campaign by then.
 */
@ApplicationTest
class UnwrittenRoundTripTests {

    @TempDir
    Path dir;

    @Autowired
    private PlayState state;
    @Autowired
    private CampaignStore store;
    @Autowired
    private CampaignOrder order;
    @Autowired
    private CampaignLoader loader;
    @Autowired
    private PlatformTransactionManager transactions;
    @Autowired
    private JdbcTemplate jdbc;

    private final GameSession campaign = new GameSession("Kept", "KE" + UUID.randomUUID().toString().substring(0, 8));
    private final UUID id = campaign.getId();
    private final GameMap map = new GameMap(id, "Map", 0, true);
    private final Token hero = new Token(id, map.getId(), TokenType.PC, "Hero", 1, 1, "#ffffff", null, null);
    private final Token orc = new Token(id, map.getId(), TokenType.NPC, "Orc", 5, 5, "#000000", null, null);
    private final UUID fight = UUID.randomUUID();
    private final AtomicLong now = new AtomicLong();

    /** The database's transactions, whose commits do not come to an end the server hears of, or do not begin. */
    private final class Broken implements PlatformTransactionManager {

        private final boolean begins;

        private Broken(boolean begins) {
            this.begins = begins;
        }

        @Override
        public TransactionStatus getTransaction(TransactionDefinition definition) {
            if (!begins) {
                throw new DataAccessResourceFailureException("no connection");
            }
            return transactions.getTransaction(definition);
        }

        @Override
        public void commit(TransactionStatus status) {
            transactions.commit(status);
            throw new DataAccessResourceFailureException("the connection broke");
        }

        @Override
        public void rollback(TransactionStatus status) {
            transactions.rollback(status);
        }
    }

    @BeforeEach
    void setUp() {
        inTransaction(() -> {
            state.save(Kinds.GAME_SESSION, campaign);
            state.save(Kinds.GAME_MAP, map);
            state.save(Kinds.TOKEN, hero);
            state.save(Kinds.TOKEN, orc);
        });
    }

    @AfterEach
    void tearDown() {
        inTransaction(() -> state.delete(Kinds.GAME_SESSION, id, id));
    }

    private void inTransaction(Runnable work) {
        new TransactionTemplate(transactions).executeWithoutResult(_ -> work.run());
    }

    /** A server's writer; each look at the clock is so many milliseconds on. */
    private DelayedWrites server(PlatformTransactionManager with, long step) {
        return new DelayedWrites(state.writer(), with, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), dir), () -> now.addAndGet(step));
    }

    private static Change now(Token token) {
        return new Change(Kinds.TOKEN, token.getId(), Kinds.TOKEN.toStored().apply(token), false);
    }

    /** The hero moves, the orc goes and a fight begins, on a server that cannot write that before it stops. */
    private void playAndStop(PlatformTransactionManager with) {
        DelayedWrites server = server(with, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        hero.setX(9);
        server.changed(id, List.of(now(hero), new Change(Kinds.TOKEN, orc.getId(), null, false)));
        OffsetDateTime at = OffsetDateTime.parse("2026-12-25T20:15:30.123456Z");
        server.later(id, LaterWrite.of(LogStatement.FIGHT.sql(), fight, id, map.getId(), at));
        server.later(id, LaterWrite.of(LogStatement.FIGHT_LINE.sql(), fight, at, 1, "The orc falls", false));
        assertThat(server.writeNow(id)).isFalse();
        server.later(id, LaterWrite.of(LogStatement.FIGHT_LINE.sql(), fight, at, 2, "Quiet", true));
        server.stop();
        assertThat(files()).hasSize(1);
    }

    private void startAgain() {
        new UnwrittenRestore(new UnwrittenFiles(dir, Clock.systemUTC()), state.writer(), server(transactions, 0))
                .start();
    }

    private List<Path> files() {
        try (var files = Files.list(dir)) {
            return files.toList();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private void assertPutBack() {
        CampaignRows read = loader.load(id);
        assertThat(((Rows.TokenRow) read.get(Kinds.TOKEN, hero.getId()).row()).x()).isEqualTo(9);
        assertThat(read.get(Kinds.TOKEN, orc.getId())).isNull();
        assertThat(jdbc.queryForList("select text from fight_log_line where fight_id = ? order by seq", String.class,
                fight)).containsExactly("The orc falls", "Quiet");
    }

    private double heroInTheDatabase() {
        return ((Rows.TokenRow) loader.load(id).get(Kinds.TOKEN, hero.getId()).row()).x();
    }

    @Test
    void whatCouldNotBeWrittenIsPutBackAtTheNextStart_once() throws IOException {
        playAndStop(new Broken(false));
        assertThat(heroInTheDatabase()).isEqualTo(1);
        Path file = files().getFirst();
        String text = Files.readString(file);

        startAgain();

        assertPutBack();
        assertThat(files()).isEmpty();

        // As when the server was killed before it could delete the file
        Files.writeString(file, text);
        startAgain();
        assertPutBack();
        assertThat(files()).isEmpty();
    }

    /** The save the server never heard the end of is in the database: the fight's lines are not to be there twice. */
    @Test
    void whatMayHaveBeenWrittenIsNotSentTwice() {
        playAndStop(new Broken(true));
        assertThat(heroInTheDatabase()).isEqualTo(9);

        startAgain();

        assertPutBack();
        assertThat(files()).isEmpty();
    }

    @Test
    void onceSomebodyHasPlayedOnNothingIsPutBack_andTheFileStays() {
        playAndStop(new Broken(false));
        inTransaction(() -> state.find(Kinds.TOKEN, id, hero.getId()).orElseThrow().setX(3));

        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(3);
        assertThat(files()).hasSize(1);
    }

    @Test
    void aCampaignThatIsGoneIsNotMadeAgain() {
        playAndStop(new Broken(false));
        inTransaction(() -> state.delete(Kinds.GAME_SESSION, id, id));

        startAgain();

        assertThat(loader.load(id)).isNull();
        assertThat(files()).hasSize(1);
    }

    /** The server stops while a commit, which resets the join code, is still under way: does it commit after all? */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void aCommitThatIsUnderWayAsTheServerStopsIsNotUndone_andWithoutItWhatWaitedIsPutBack(boolean commits) {
        DelayedWrites server = server(transactions, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        String code = campaign.getJoinCode();
        hero.setX(9);
        orc.setX(7);
        server.changed(id, List.of(nowCampaign(), now(hero), now(orc)));
        campaign.setJoinCode("NEW" + code);
        hero.setX(12);

        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            server.startCommit(id);
            server.writeInCommit(id, List.of(nowCampaign()), List.of(now(hero)));
            Thread stopping = Thread.ofPlatform().start(server::stop);
            try {
                assertThat(stopping.join(Duration.ofSeconds(30))).isTrue();
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
            assertThat(files()).hasSize(1);
            if (!commits) {
                status.setRollbackOnly();
            }
        });
        startAgain();

        CampaignRows read = loader.load(id);
        assertThat(((Rows.GameSessionRow) read.get(Kinds.GAME_SESSION, id).row()).joinCode())
                .isEqualTo(commits ? "NEW" + code : code);
        assertThat(heroInTheDatabase()).isEqualTo(commits ? 12 : 9);
        assertThat(((Rows.TokenRow) read.get(Kinds.TOKEN, orc.getId()).row()).x()).isEqualTo(7);
        assertThat(files()).isEmpty();
    }

    /**
     * The database is there, but somebody holds the hero's row: the commit goes on without its move, which only waits
     * in memory once the commit has ended.
     */
    @Test
    void whatACommitUnderWayAtTheStopHadToLeaveOutIsWritten() throws InterruptedException {
        DelayedWrites server = server(transactions, 1);
        server.start(mock(ScheduledExecutorService.class));
        campaign.setJoinCode("NEW" + campaign.getJoinCode());
        hero.setX(12);
        CountDownLatch held = new CountDownLatch(1);
        CountDownLatch letGo = new CountDownLatch(1);
        Thread holder = Thread.ofPlatform().start(() -> inTransaction(() -> {
            jdbc.queryForList("select id from token where id = ? for update", hero.getId());
            held.countDown();
            await(letGo);
        }));
        await(held);
        AtomicReference<Thread> stopping = new AtomicReference<>();

        inTransaction(() -> {
            server.startCommit(id);
            server.writeInCommit(id, List.of(nowCampaign()), List.of(now(hero)));
            letGo.countDown();
            stopping.set(Thread.ofPlatform().start(server::stop));
            try {
                stopping.get().join(Duration.ofSeconds(1));
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        });
        server.committed(id);

        assertThat(stopping.get().join(Duration.ofSeconds(30))).isTrue();
        assertThat(holder.join(Duration.ofSeconds(30))).isTrue();
        assertThat(heroInTheDatabase()).isEqualTo(12);
        assertThat(files()).isEmpty();
    }

    private static void await(CountDownLatch latch) {
        try {
            assertThat(latch.await(30, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    private Change nowCampaign() {
        return new Change(Kinds.GAME_SESSION, id, Kinds.GAME_SESSION.toStored().apply(campaign), false);
    }

    /** A start could not put the first back, and the campaign was played on: the later has what was seen last. */
    @Test
    void ofTwoFilesFromTheSameSaveTheLaterIsPutBack() throws InterruptedException {
        for (int x : List.of(9, 11)) {
            DelayedWrites server = server(new Broken(false), 20_000);
            server.start(mock(ScheduledExecutorService.class));
            hero.setX(x);
            server.changed(id, List.of(now(hero)));
            Thread.sleep(5); // the file is named after the time
            server.stop();
        }
        assertThat(files()).hasSize(2);

        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(11);
        assertThat(files()).singleElement().satisfies(file -> assertThat(Files.readString(file)).contains("9.0"));
    }

    /** The hero moves, and a token comes to a map that is not there, on a server that cannot write that. */
    private Token stopWithOneTheDatabaseRefuses() {
        DelayedWrites server = server(new Broken(false), 20_000);
        server.start(mock(ScheduledExecutorService.class));
        hero.setX(9);
        Token nowhere = new Token(id, UUID.randomUUID(), TokenType.NPC, "Lost", 0, 0, "#000000", null, null);
        server.changed(id, List.of(now(nowhere), now(hero)));
        server.stop();
        return nowhere;
    }

    /** As with a full disk, or when the server is killed between the two. */
    @Test
    void whatTheDatabaseRefusesIsNotLostWhenTheFileCouldNotBeWrittenAgain() throws IOException {
        stopWithOneTheDatabaseRefuses();
        Path file = files().getFirst();
        String text = Files.readString(file);
        startAgain();
        Files.writeString(file, text);

        startAgain();
        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(9);
        assertThat(files()).containsExactly(file);
        assertThat(file).hasContent(text);
    }

    @Test
    void whatTheDatabaseRefusesStaysInTheFile_andTheRestIsPutBack() throws IOException {
        Token nowhere = stopWithOneTheDatabaseRefuses();

        startAgain();
        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(9);
        assertThat(Unwritten.fromJson(Files.readString(files().getFirst())).campaigns()).singleElement()
                .satisfies(left -> assertThat(left.changes()).extracting(Change::id).containsExactly(nowhere.getId()));
    }
}
