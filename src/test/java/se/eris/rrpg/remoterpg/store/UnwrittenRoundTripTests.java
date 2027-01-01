package se.eris.rrpg.remoterpg.store;

import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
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
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * A server that stops while the database is away, and the next one: what the first could not write the second puts back,
 * unless the database has something else of the campaign by then.
 */
@Tag(TestTags.SLOW)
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
    /** Waits for a locked row for a shorter time than the app's, as many of these tests have one locked. */
    private RowWriter writer;

    private final GameSession campaign = new GameSession("Kept", "KE" + UUID.randomUUID().toString().substring(0, 8));
    private final UUID id = campaign.getId();
    private final GameMap map = new GameMap(id, "Map", 0, true);
    private final Token hero = new Token(id, map.getId(), TokenType.PC, "Hero", 1, 1, "#ffffff", null, null);
    private final Token orc = new Token(id, map.getId(), TokenType.NPC, "Orc", 5, 5, "#000000", null, null);
    private final UUID fight = UUID.randomUUID();
    private final AtomicLong now = new AtomicLong();

    /** The database's transactions, whose commits do not come to an end the server hears of, or do not begin. */
    private class Broken implements PlatformTransactionManager {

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
        writer = new RowWriter(jdbc, Duration.ofMillis(200));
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
        return new DelayedWrites(writer, with, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), dir, null, null), () -> now.addAndGet(step));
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
        new UnwrittenRestore(new UnwrittenFiles(dir, Clock.systemUTC()), writer, server(transactions, 0))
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

    /** Somebody else's transaction, which holds the hero's row until it is let go. */
    private final class Holder {

        private final CountDownLatch letGo = new CountDownLatch(1);
        private final Thread thread;

        private Holder() {
            CountDownLatch held = new CountDownLatch(1);
            thread = Thread.ofPlatform().start(() -> inTransaction(() -> {
                jdbc.queryForList("select id from token where id = ? for update", hero.getId());
                held.countDown();
                await(letGo);
            }));
            await(held);
        }

        private void letGo() {
            letGo.countDown();
            assertThat(ends(thread, 30)).isTrue();
        }
    }

    private static boolean ends(Thread thread, int seconds) {
        try {
            return thread.join(Duration.ofSeconds(seconds));
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * A commit that writes the campaign, and has to leave the hero's move out as somebody holds its row: the move only
     * waits in memory once the commit has ended.
     */
    private void commitWithoutTheHero(DelayedWrites server, Holder holder, Runnable beforeItEnds) {
        inTransaction(() -> {
            server.startCommit(id);
            server.writeInCommit(id, List.of(nowCampaign()), List.of(now(hero)));
            holder.letGo();
            beforeItEnds.run();
        });
        server.committed(id);
    }

    @Test
    void whatACommitUnderWayAtTheStopHadToLeaveOutIsWritten() {
        DelayedWrites server = server(transactions, 1);
        server.start(mock(ScheduledExecutorService.class));
        hero.setX(12);
        AtomicReference<Thread> stopping = new AtomicReference<>();

        commitWithoutTheHero(server, new Holder(), () -> {
            stopping.set(Thread.ofPlatform().start(server::stop));
            assertThat(ends(stopping.get(), 1)).as("the connections close after the stop").isFalse();
        });

        assertThat(ends(stopping.get(), 30)).isTrue();
        assertThat(heroInTheDatabase()).isEqualTo(12);
        assertThat(files()).isEmpty();
    }

    /** The stop writes the campaign itself as the commit comes, which waits for that. */
    @Test
    void soItIsOfACommitThatWaitsForTheStopsOwnSave() {
        CountDownLatch stopSaves = new CountDownLatch(1);
        AtomicReference<Thread> committing = new AtomicReference<>();
        DelayedWrites server = server(new Broken(true) {
            @Override
            public void commit(TransactionStatus status) {
                if (stopSaves.getCount() > 0) {
                    stopSaves.countDown();
                    Awaitility.await().until(() -> committing.get() != null
                            && committing.get().getState() == Thread.State.TIMED_WAITING);
                }
                transactions.commit(status);
            }
        }, 1);
        server.start(mock(ScheduledExecutorService.class));
        orc.setX(7);
        server.changed(id, List.of(now(orc)));
        hero.setX(12);
        Holder holder = new Holder();
        AtomicBoolean waited = new AtomicBoolean();

        Thread stopping = Thread.ofPlatform().start(server::stop);
        await(stopSaves);
        committing.set(Thread.ofPlatform().start(() -> commitWithoutTheHero(server, holder,
                () -> waited.set(!ends(stopping, 1)))));

        assertThat(ends(committing.get(), 30)).isTrue();
        assertThat(ends(stopping, 30)).isTrue();
        assertThat(waited).as("the connections close after the stop").isTrue();
        assertThat(heroInTheDatabase()).isEqualTo(12);
        assertThat(files()).isEmpty();
    }

    /** The stop gives up waiting for the commit and makes the file; then the commit ends, or fails after all. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void whatACommitThatOutlastsTheStopHadToLeaveOutIsPutBack_ifItCommits(boolean commits) throws IOException {
        DelayedWrites server = server(transactions, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        orc.setX(7);
        server.changed(id, List.of(now(orc)));
        hero.setX(12);

        outlastTheStop(server, commits);
        // Nothing that a version before could not read, and put back
        assertThat(Files.readString(files().getFirst())).doesNotContain("newer").contains("\"format\":2");
        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(commits ? 12 : 1);
        assertThat(((Rows.TokenRow) loader.load(id).get(Kinds.TOKEN, orc.getId()).row()).x()).isEqualTo(7);
        assertThat(files()).isEmpty();
    }

    /** Nothing waited of the campaign, but another has something that makes the stop leave a file. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void soItIsWhenNothingElseOfTheCampaignWaited(boolean commits) throws IOException {
        DelayedWrites server = server(transactions, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        UUID gone = UUID.randomUUID();
        Token lost = new Token(gone, UUID.randomUUID(), TokenType.NPC, "Lost", 0, 0, "#000000", null, null);
        server.changed(gone, List.of(now(lost)));
        hero.setX(12);

        outlastTheStop(server, commits);
        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(commits ? 12 : 1);
        assertThat(UnwrittenText.fromJson(Files.readString(files().getFirst())).campaigns())
                .extracting(Unwritten.OfCampaign::campaign).containsExactly(gone);
    }

    /** What the commit left out is then all that the stop makes the file for. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void soItIsWhenNothingElseWaitedAtAll(boolean commits) {
        DelayedWrites server = server(transactions, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        hero.setX(12);

        outlastTheStop(server, commits);
        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(commits ? 12 : 1);
        assertThat(files()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void soItIsWhenAnEarlierMoveOfTheSameTokenWaited(boolean commits) {
        DelayedWrites server = server(transactions, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        hero.setX(9);
        server.changed(id, List.of(now(hero)));
        hero.setX(12);

        outlastTheStop(server, commits);
        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(commits ? 12 : 9);
        assertThat(files()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void theLinesOfTheLogsAreSentOnce(boolean commits) {
        DelayedWrites server = server(transactions, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        OffsetDateTime at = OffsetDateTime.parse("2026-12-25T20:15:30.123456Z");
        server.later(id, LaterWrite.of(LogStatement.FIGHT.sql(), fight, id, map.getId(), at));
        server.later(id, LaterWrite.of(LogStatement.FIGHT_LINE.sql(), fight, at, 1, "One", false));
        hero.setX(12);

        outlastTheStop(server, commits);
        startAgain();

        assertThat(jdbc.queryForList("select text from fight_log_line where fight_id = ?", String.class, fight))
                .containsExactly("One");
        assertThat(files()).isEmpty();
    }

    /** Neither of the two of the campaign stays behind then. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void aFileThatWasPutBackButNotDeletedGoesAtTheNextStart(boolean commits) throws IOException {
        DelayedWrites server = server(transactions, 20_000);
        server.start(mock(ScheduledExecutorService.class));
        orc.setX(7);
        server.changed(id, List.of(now(orc)));
        hero.setX(12);
        outlastTheStop(server, commits);
        Path file = files().getFirst();
        String json = Files.readString(file);
        startAgain();
        Files.writeString(file, json);

        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(commits ? 12 : 1);
        assertThat(files()).isEmpty();
    }

    private void outlastTheStop(DelayedWrites server, boolean commits) {
        Holder holder = new Holder();
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            server.startCommit(id);
            server.writeInCommit(id, List.of(nowCampaign()), List.of(now(hero)));
            holder.letGo();
            assertThat(ends(Thread.ofPlatform().start(server::stop), 30)).isTrue();
            if (!commits) {
                status.setRollbackOnly();
            }
        });
        if (commits) {
            server.committed(id);
        } else {
            server.notCommitted(id);
        }
        assertThat(files()).hasSize(1);
        assertThat(heroInTheDatabase()).isEqualTo(1);
    }

    /** One that tells of the save under way what it wrote anew, rather than having the campaign twice. */
    @Test
    void aFileOfAVersionBeforeIsPutBackToo() throws IOException {
        hero.setX(9);
        orc.setX(7);
        UUID has = writer.saveOf(id);
        Unwritten.Attempt underWay = new Unwritten.Attempt(has, 0,
                Set.of(new DelayedWrites.Key(Kinds.TOKEN, hero.getId())));
        UnwrittenFiles.save(UnwrittenFiles.in(dir, Instant.now()), new Unwritten(writer.schemaVersion(),
                List.of(new Unwritten.OfCampaign(id, UUID.randomUUID(), List.of(underWay), UUID.randomUUID(),
                        List.of(now(hero), now(orc)), List.of())))::writeTo);

        startAgain();

        assertThat(heroInTheDatabase()).isEqualTo(1);
        assertThat(((Rows.TokenRow) loader.load(id).get(Kinds.TOKEN, orc.getId()).row()).x()).isEqualTo(7);
        assertThat(files()).isEmpty();
    }

    @Test
    void whatACommitAfterTheStopHadToLeaveOutIsWrittenAsItEnds() {
        DelayedWrites server = server(transactions, 1);
        server.start(mock(ScheduledExecutorService.class));
        server.stop();
        hero.setX(12);

        commitWithoutTheHero(server, new Holder(), () -> { });

        assertThat(heroInTheDatabase()).isEqualTo(12);
    }

    /** Whether the server stops waiting for a commit under way: there is nothing to put in a file, and it may end. */
    @Test
    void aStopThatIsCutShortWithNothingUnwrittenLeavesNoFile_andTheCommitGoesOn() {
        DelayedWrites server = server(transactions, 1);
        server.start(mock(ScheduledExecutorService.class));
        hero.setX(12);

        inTransaction(() -> {
            server.startCommit(id);
            Thread stopping = Thread.ofPlatform().start(server::stop);
            assertThat(ends(stopping, 1)).isFalse();
            stopping.interrupt();
            assertThat(ends(stopping, 30)).isTrue();
            server.writeInCommit(id, List.of(nowCampaign()), List.of(now(hero)));
        });
        server.committed(id);

        assertThat(files()).isEmpty();
        assertThat(heroInTheDatabase()).isEqualTo(12);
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
        assertThat(UnwrittenText.fromJson(Files.readString(files().getFirst())).campaigns()).singleElement()
                .satisfies(left -> assertThat(left.changes()).extracting(Change::id).containsExactly(nowhere.getId()));
    }
}
