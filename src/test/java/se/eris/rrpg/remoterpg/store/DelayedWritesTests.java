package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.assertj.core.api.InstanceOfAssertFactories;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.stubbing.Answer;
import org.springframework.boot.health.contributor.Status;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.util.unit.DataSize;
import se.eris.rrpg.remoterpg.TestTags;
import se.eris.rrpg.remoterpg.Waits;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFileAttributeView;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atMost;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Changes wait until the oldest of a campaign has waited the delay, then are written at once, each thing once with what
 * it is now; what fails waits again; a campaign goes from memory only with nothing unwritten; a stop writes all.
 */
@Tag(TestTags.SLOW)
@ExtendWith(OutputCaptureExtension.class)
class DelayedWritesTests {

    @TempDir
    Path unwrittenDir;

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final RowWriter writer = mock(RowWriter.class);
    private final CampaignLoader loader = mock(CampaignLoader.class);
    private final CampaignStore store = new CampaignStore(loader, mock(JdbcTemplate.class), now::get, Runnable::run);
    private final CampaignOrder order = new CampaignOrder();
    private final FakeTransactions transactions = new FakeTransactions();
    private final UUID campaign = UUID.randomUUID();
    private final Token token = new Token(campaign, UUID.randomUUID(), TokenType.PC, "Hero", 0, 0, "#fff", null, null);

    private DelayedWrites delayed(Duration delay) {
        return new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(delay, Duration.ofMinutes(30), unwrittenDir, null, null), now::get);
    }

    private Change moved(double x, boolean children) {
        token.setX(x);
        return new Change(Kinds.TOKEN, token.getId(), Kinds.TOKEN.toStored().apply(token), children);
    }

    @SuppressWarnings("unchecked")
    private List<List<Change>> written(int times) {
        ArgumentCaptor<Collection<Change>> captor = ArgumentCaptor.forClass(Collection.class);
        verify(writer, times(times)).write(any(), captor.capture(), eq(false));
        return captor.getAllValues().stream().map(c -> (List<Change>) new ArrayList<>(c)).toList();
    }

    @Test
    void nothingIsWrittenBeforeTheDelay_thenEachThingOnceWithWhatItIsNow() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.changed(campaign, List.of(moved(1, true)));
        now.addAndGet(3_000);
        delayed.changed(campaign, List.of(moved(2, false)));
        delayed.tick();
        verify(writer, never()).write(any(), any(), anyBoolean());
        assertThat(delayed.hasUnwritten(campaign)).isTrue();
        assertThat(delayed.unwritten()).isEqualTo(1);

        now.addAndGet(2_000); // the oldest waited five seconds
        delayed.tick();
        List<Change> batch = written(1).getFirst();
        assertThat(batch).hasSize(1);
        assertThat(((Rows.TokenRow) batch.getFirst().now().row()).x()).isEqualTo(2);
        assertThat(batch.getFirst().childrenChanged()).isTrue(); // the first change's states are written too
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
        assertThat(transactions.commits).hasValue(1);
    }

    @Test
    void withoutADelayChangesAreWrittenOnceTheyCommit() {
        delayed(Duration.ZERO).changed(campaign, List.of(moved(1, false)));
        assertThat(written(1)).hasSize(1);
    }

    @Test
    void whatFailsWaitsAgainInFrontOfNewerChanges_andIsTriedAgainLater() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new IllegalStateException("database down")).doReturn(List.of()).when(writer)
                .write(any(), any(), anyBoolean());
        Change first = moved(1, true);
        delayed.changed(campaign, List.of(first));
        now.addAndGet(5_000);
        delayed.tick();
        assertThat(delayed.hasUnwritten(campaign)).isTrue();
        assertThat(transactions.rollbacks).hasValue(1);

        delayed.changed(campaign, List.of(moved(2, false)));
        delayed.tick(); // not yet: it waits a little before trying again
        now.addAndGet(60_000);
        delayed.tick();
        List<List<Change>> batches = written(2);
        Change retried = batches.get(1).getFirst();
        assertThat(((Rows.TokenRow) retried.now().row()).x()).isEqualTo(2);
        assertThat(retried.childrenChanged()).isTrue();
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
    }

    @Test
    void aThingDeletedAndMadeAgainHasItsChildRowsWrittenAgain() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.changed(campaign, List.of(new Change(Kinds.TOKEN, token.getId(), null, false)));
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(5_000);
        delayed.tick();

        Change merged = written(1).getFirst().getFirst();
        assertThat(merged.now()).isNotNull();
        assertThat(merged.childrenChanged()).isTrue(); // the old states go, as the deletion would have taken them
    }

    @Test
    void aChangeTheDatabaseKeepsRefusingIsFoundAndWaits_whileTheCampaignsOtherChangesAreWritten() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(bad), moved(1, false)));

        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            assertThat(delayed.writeNow(campaign)).isFalse();
        }
        assertThat(delayed.unwritten()).isEqualTo(2); // the whole batch failed each time

        assertThat(delayed.writeNow(campaign)).isFalse();
        assertThat(delayed.unwritten()).isEqualTo(1);
        assertThat(tried(3).getLast()).extracting(Change::id).containsExactly(token.getId());
        assertThat(transactions.commits).as("the rest, in one transaction").hasValue(1);
        assertThat(delayed.failing(DelayedWrites.ISOLATE_AFTER + 1)).isEqualTo(1); // the bad one still counts

        delayed.writeNow(campaign);
        assertThat(delayed.unwritten()).isEqualTo(1); // and keeps waiting, as before
        assertThat(delayed.failing(DelayedWrites.ISOLATE_AFTER + 2)).isEqualTo(1);
        doReturn(List.of()).when(writer).writeOrLeave(any(), any());
        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
        assertThat(delayed.failing(1)).isZero();
    }

    /** Found by halves, one among many takes a few steps: the campaign's writing is not held for one step each. */
    @Test
    void oneRefusedAmongThousandsIsFoundInAFewSteps() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        List<Change> many = IntStream.range(0, 4_096).mapToObj(i -> npc(new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, "Orc " + i, 0, 0, "#000", null, null))).toList();
        refuse(many.get(1_234).id(), new IllegalStateException("refused"));
        delayed.changed(campaign, many);

        for (int i = 0; i <= DelayedWrites.ISOLATE_AFTER; i++) {
            assertThat(delayed.writeNow(campaign)).isFalse();
        }

        assertThat(delayed.unwritten()).isEqualTo(1);
        verify(writer, atMost(25)).writeOrLeave(any(), any());
    }

    /** A commit holds the campaign's turn while it waits: it writes what is left itself. */
    @Test
    void whileTheRefusedAreLookedFor_aCommitGetsItsTurnAtTheNextStep() throws Exception {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        List<Change> many = IntStream.range(0, 64).mapToObj(i -> npc(new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, "Orc " + i, 0, 0, "#000", null, null))).toList();
        refuse(many.getFirst().id(), new IllegalStateException("refused"));
        delayed.changed(campaign, many);
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        AtomicReference<Thread> commit = new AtomicReference<>();
        doAnswer(_ -> {
            if (commit.get() == null) {
                commit.set(Thread.ofPlatform().start(() -> {
                    delayed.startCommit(campaign);
                    delayed.writeInCommit(campaign, List.of(), List.of());
                    delayed.committed(campaign);
                }));
                Waits.until("the commit to wait", () -> commit.get().getState() == Thread.State.TIMED_WAITING);
                throw new IllegalStateException("refused");
            }
            return List.of();
        }).when(writer).writeOrLeave(any(), any());

        assertThat(delayed.writeNow(campaign)).isFalse();
        commit.get().join();

        assertThat(tried(2)).as("the writer's one step, then the commit's").extracting(List::size)
                .containsExactly(64, 64);
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void whenTheRefusedAreLookedFor_deletionsGoFirst_inTheOrderOfTheForeignKeys() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new IllegalStateException("refused")).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false), new Change(Kinds.TOKEN, UUID.randomUUID(), null, false),
                new Change(Kinds.WALL, UUID.randomUUID(), null, false)));
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }

        assertThat(delayed.writeNow(campaign)).isTrue();

        List<Change> written = tried(1).getFirst();
        assertThat(written).extracting(Change::now).containsExactly(null, null, written.getLast().now());
        assertThat(written.getLast().id()).isEqualTo(token.getId());
        // Deletions go the kinds' order back: what points at others before what it points at.
        assertThat(Kinds.ALL.indexOf(written.get(0).kind())).isGreaterThan(Kinds.ALL.indexOf(written.get(1).kind()));
    }

    @Test
    void theHealthIsDownWhileACampaignsChangesKeepFailingToBeWritten() {
        DelayedWrites delayed = delayed(Duration.ZERO);
        PlayStateHealthIndicator health = new PlayStateHealthIndicator(delayed);
        doThrow(new IllegalStateException("database down")).when(writer).write(any(), any(), anyBoolean());

        delayed.changed(campaign, List.of(moved(1, false)));
        assertThat(health.health().getStatus()).isEqualTo(Status.UP); // once may be a hiccup
        delayed.writeNow(campaign);
        delayed.writeNow(campaign);
        assertThat(health.health().getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.health().getDetails()).containsEntry("unwritten", 1).containsEntry("failingCampaigns", 1);

        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
        delayed.writeNow(campaign);
        assertThat(health.health().getStatus()).isEqualTo(Status.UP);
    }

    @Test
    void aDeletedCampaignsChangesAreDropped() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.deleted(campaign);
        now.addAndGet(10_000);
        delayed.tick();
        verify(writer, never()).write(any(), any(), anyBoolean());
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
    }

    @Test
    void writingNowDoesNotWaitForTheDelay() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.changed(campaign, List.of(moved(1, false)));
        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(written(1)).hasSize(1);
        assertThat(delayed.writeNow(UUID.randomUUID())).isTrue();
    }

    @Test
    void anIdleCampaignIsForgotten_butNotWithAnythingUnwrittenOrItsTurnTaken() throws Exception {
        GameSession session = new GameSession("Campaign", "JOIN");
        session.setId(campaign);
        when(loader.load(campaign)).thenReturn(UnitOfWorkTests.rows(campaign,
                Map.of(Kinds.GAME_SESSION, List.of(session))));
        store.committed(campaign);
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(Duration.ofMinutes(31).toMillis());

        delayed.forgetIdle();
        assertThat(store.isLoaded(campaign)).isTrue(); // its change is not written yet

        delayed.writeNow(campaign);
        CountDownLatch taken = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(1);
        Thread user = Thread.ofVirtual().start(() -> {
            order.lock(campaign);
            taken.countDown();
            try {
                done.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            order.unlock(campaign);
        });
        taken.await();
        delayed.forgetIdle();
        assertThat(store.isLoaded(campaign)).isTrue(); // in use by another thread
        done.countDown();
        user.join();

        delayed.forgetIdle();
        assertThat(store.isLoaded(campaign)).isFalse();
    }

    @Test
    void itStopsAfterTheWebServer_onceTheRequestsUnderWayAreDone() {
        assertThat(delayed(Duration.ZERO).getPhase())
                .isLessThan(WebServerApplicationContext.START_STOP_LIFECYCLE_PHASE)
                .isLessThan(WebServerApplicationContext.GRACEFUL_SHUTDOWN_PHASE);
    }

    @Test
    void stoppingWritesEverything() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.start();
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.stop();
        assertThat(written(1)).hasSize(1);
        assertThat(delayed.isRunning()).isFalse();

        delayed.changed(campaign, List.of(moved(2, false))); // after the stop: at once
        assertThat(written(2)).hasSize(2);
    }

    /** Until it is asked, everything is refused at once, and its own next ping may come after the stop. */
    @Test
    void stoppingAsksADatabaseThatIsAwayWhetherItIsBack() {
        DatabaseWatch watch = mock(DatabaseWatch.class);
        when(watch.isAway()).thenReturn(true);
        when(watch.ping()).then(_ -> {
            when(watch.isAway()).thenReturn(false);
            return true;
        });
        doAnswer(_ -> {
            if (watch.isAway()) {
                throw new DataAccessResourceFailureException("no connection");
            }
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        DelayedWrites delayed = new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), unwrittenDir, null, null), now::get, watch);
        delayed.changed(campaign, List.of(moved(1, false)));

        delayed.stop();

        assertThat(written(1)).hasSize(1);
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
    }

    /** The stop has only so long: what is left of it is for saving what could not be written. */
    @Test
    void stoppingAsksADatabaseThatIsAwayOnlyWhileThereIsTimeForTheAnswer() throws IOException {
        DatabaseWatch watch = mock(DatabaseWatch.class);
        when(watch.isAway()).thenReturn(true);
        when(watch.ping()).then(_ -> {
            now.addAndGet(4_000);
            return false;
        });
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());
        DelayedWrites delayed = new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), unwrittenDir, null, null),
                () -> now.addAndGet(100), watch);
        delayed.changed(campaign, List.of(moved(1, false)));
        long began = now.get();

        delayed.stop();

        assertThat(now.get() - began).isLessThan(16_500);
        verify(watch, times(3)).ping();
        try (var files = Files.list(unwrittenDir)) {
            assertThat(files).hasSize(1);
        }
        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
    }

    /** Of the two the logs may be far more, and running out of memory for them ends the server. */
    @Test
    void thePlayStateIsSavedFirst_andStaysWhenTheLogsCannotBe() throws IOException {
        doThrow(new IllegalStateException("database down")).when(writer).write(any(), any(), anyBoolean());
        DelayedWrites delayed = new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), unwrittenDir, null, null),
                () -> now.addAndGet(20_000));
        delayed.changed(campaign, List.of(moved(1, false)));
        Object fails = new Object() {
            @SuppressWarnings("unused")
            public String getText() {
                throw new IllegalStateException("cannot be saved");
            }
        };
        delayed.later(campaign, LaterWrite.of("insert into dice_roll (roll) values (?)", fails));

        delayed.stop();

        try (var files = Files.list(unwrittenDir)) {
            List<Path> saved = files.toList();
            assertThat(saved).hasSize(1);
            assertThat(saved.getFirst().getFileName().toString()).endsWith(".json");
            assertThat(Files.readString(saved.getFirst())).contains(token.getId().toString())
                    .doesNotContain("dice_roll");
        }
        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
    }

    @Test
    void whatCannotBeWrittenWhenStoppingIsSavedAsJson() throws IOException {
        doThrow(new IllegalStateException("database down")).when(writer).write(any(), any(), anyBoolean());
        // Each look at the clock is twenty seconds on: the stop gives up after its first try.
        DelayedWrites delayed = new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), unwrittenDir, null, null),
                () -> now.addAndGet(20_000));
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.later(campaign, LaterWrite.of("insert into dice_roll (id, roll) values (?, ?)", "a-roll", null));
        String unseen = "" + (char) 0x9b + (char) 0x202e;
        delayed.later(campaign, LaterWrite.of("update dice_roll set roll = ?", unseen));
        delayed.stop();

        try (var files = Files.list(unwrittenDir)) {
            List<Path> saved = files.toList();
            assertThat(saved).hasSize(1);
            assertThat(Files.readString(saved.getFirst())).contains("\"table\":\"token\"")
                    .contains(token.getId().toString()).contains(campaign.toString())
                    .contains("\"statement\":\"insert into dice_roll (id, roll) values (?, ?)\"")
                    .contains("\"values\":[\"a-roll\",null]").isASCII()
                    .containsIgnoringCase("\\u009b\\u202e");
        }
        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
    }

    @Test
    void aCommitWritesWhatWaitsAfterItsOwn_eachThingOnceWithWhatItIsNow() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        Participant member = new Participant(campaign, "Player", Role.PLAYER);
        Change joined = new Change(Kinds.PARTICIPANT, member.getId(), Kinds.PARTICIPANT.toStored().apply(member), false);
        delayed.changed(campaign, List.of(moved(1, true)));

        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(joined), List.of(npc(other), moved(2, false)));

        InOrder inOrder = inOrder(writer);
        inOrder.verify(writer).waitBrieflyForLocks();
        inOrder.verify(writer).write(campaign, List.of(joined), true);
        inOrder.verify(writer).writeOrLeave(eq(campaign), any());
        List<Change> rest = tried(1).getFirst();
        assertThat(rest).extracting(Change::id).containsExactly(token.getId(), other.getId());
        assertThat(((Rows.TokenRow) rest.getFirst().now().row()).x()).isEqualTo(2);
        assertThat(rest.getFirst().childrenChanged()).isTrue();
        assertThat(delayed.hasUnwritten(campaign)).as("until the commit is through").isTrue();

        delayed.committed(campaign);

        assertThat(delayed.unwritten()).isZero();
        now.addAndGet(60_000);
        delayed.tick();
        written(0);
    }

    /** A map hidden, say: it does not wait for the next save, but nor does the one who hid it. */
    @Test
    void whatHurriesIsWrittenAtTheNextLook_withAllThatWaits() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.tick();
        written(0);

        delayed.changed(campaign, List.of(moved(2, false)));
        delayed.soon(campaign);
        delayed.tick();

        written(1);
        assertThat(delayed.unwritten()).isZero();
        delayed.changed(campaign, List.of(moved(3, false)));
        delayed.tick();
        written(1); // that one waits as ever
    }

    @Test
    void whatHurriesStillDoesOnceTheDatabaseIsBack() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.soon(campaign);
        delayed.tick();
        assertThat(delayed.unwritten()).isEqualTo(1);

        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
        delayed.databaseIsBack();
        delayed.tick();

        assertThat(delayed.unwritten()).isZero();
    }

    /** Anybody can roll on and on, and a map just hidden is not to wait for the rolls of another campaign. */
    @Test
    void whatHurriesGoesBeforeTheLogsOfOthers_thoughItTakesLonger() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        UUID rolling = UUID.randomUUID();
        for (int i = 0; i < DelayedWrites.STATEMENTS_AT_ONCE; i++) {
            delayed.later(rolling, LaterWrite.of("insert into dice_roll (id) values (?)", i));
        }
        delayed.changed(campaign, Stream.generate(() -> npc(new Token(campaign, UUID.randomUUID(), TokenType.NPC,
                "Orc", 0, 0, "#000", null, null))).limit(2 * DelayedWrites.STATEMENTS_AT_ONCE).toList());
        delayed.soon(campaign);
        doAnswer(_ -> {
            now.addAndGet(DelayedWrites.ROUND_MS); // nobody else has a turn in this round
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());

        delayed.tick();

        assertThat(delayed.hasUnwritten(campaign)).isFalse();
        assertThat(delayed.hasUnwritten(rolling)).isTrue();
    }

    @Test
    void nothingHurriesInACampaignNothingWaitsOf() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.soon(campaign);
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.tick();
        written(0);
    }

    @Test
    void whatWaitedOfAThingACommitWritesAtOnceIsWrittenWithIt() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        GameMap map = new GameMap(campaign, "Map", 0, true);
        map.setTurn(4);
        delayed.changed(campaign, List.of(change(map)));
        map.setName("Renamed");

        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(change(map)), List.of());
        delayed.committed(campaign);

        verify(writer).write(campaign, List.of(change(map)), true);
        verify(writer, never()).writeOrLeave(any(), any());
        assertThat(delayed.unwritten()).isZero();
    }

    /** Else whoever leaves something in a campaign that cannot be written keeps everybody from changing it. */
    @Test
    void whatTheDatabaseRefusesIsLeftOutOfTheCommit_andWaits_andTheNextCommitDoesNotTryItAgain() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(bad), moved(1, false)));

        commit(delayed);

        assertThat(tried(3)).extracting(List::size).containsExactly(2, 1, 1);
        assertThat(delayed.unwritten()).as("the refused one").isEqualTo(1);
        commit(delayed, moved(2, false));
        assertThat(tried(4).getLast()).extracting(Change::id).containsExactly(token.getId());
    }

    @Test
    void whatWasRefusedAndChangedSinceIsTriedAgain_byTheNextCommitToo() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        commit(delayed, npc(bad));
        commit(delayed);
        assertThat(tried(1)).hasSize(1);

        delayed.changed(campaign, List.of(npc(bad)));
        commit(delayed);
        assertThat(tried(2)).as("changed between the commits").hasSize(2);
        commit(delayed, npc(bad));
        assertThat(tried(3)).as("changed by the commit").hasSize(3);

        doReturn(List.of()).when(writer).writeOrLeave(any(), any());
        commit(delayed, npc(bad));
        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.failing(1)).isZero();
    }

    /** Else a campaign whose settings are changed all the time would never have it written. */
    @Test
    void whatWasRefusedIsTriedAgainWhenItIsDue_howeverOftenTheCampaignCommits() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(1));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        commit(delayed, npc(bad));
        doReturn(List.of()).when(writer).writeOrLeave(any(), any());

        for (int i = 0; i < 10 && delayed.hasUnwritten(campaign); i++) {
            now.addAndGet(900);
            commit(delayed);
            delayed.tick();
        }

        assertThat(delayed.hasUnwritten(campaign)).isFalse();
    }

    @Test
    void whenTheDatabaseCannotBeReachedTheCommitFails_andWhatItTookWaitsAgain_asLongAsItHad() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(20_000);
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer).writeOrLeave(any(), any());

        delayed.startCommit(campaign);
        assertThatThrownBy(() -> delayed.writeInCommit(campaign, List.of(), List.of(moved(2, false))))
                .isInstanceOf(DataAccessResourceFailureException.class);
        delayed.notCommitted(campaign);

        assertThat(delayed.unwritten()).isEqualTo(1);
        now.addAndGet(10_000);
        delayed.tick();
        Change written = written(1).getFirst().getFirst();
        assertThat(((Rows.TokenRow) written.now().row()).x()).as("as it was before the commit that failed").isEqualTo(1);
    }

    @Test
    void theEndOfACommitThatWasNotStartedIsNothing() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.committed(campaign);
        delayed.notCommitted(campaign);
        delayed.changed(campaign, List.of(moved(1, false)));

        delayed.committed(campaign);
        delayed.notCommitted(campaign);

        assertThat(delayed.unwritten()).isEqualTo(1);
    }

    @Test
    void whileACommitWritesACampaignsChanges_theWriterLeavesThemToIt() throws Exception {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.changed(campaign, List.of(moved(1, false)));

        whileCommitting(delayed, () -> {
            delayed.changed(campaign, List.of(moved(2, false)));
            now.addAndGet(5_000);
            delayed.tick();
            written(0);
        }, () -> delayed.notCommitted(campaign));

        delayed.tick();
        assertThat(((Rows.TokenRow) written(1).getFirst().getFirst().now().row()).x()).isEqualTo(2);
    }

    /** A write that began to wait before the campaign went would else put its rows back, once they are gone. */
    @Test
    void aCampaignBeingDeletedIsNotWritten_neitherMeanwhileNorAfterwards() throws Exception {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.changed(campaign, List.of(moved(1, false)));
        AtomicReference<Thread> write = new AtomicReference<>();

        whileCommitting(delayed, () -> {
            write.set(Thread.ofPlatform().start(() -> delayed.writeNow(campaign)));
            Waits.until("the write to wait", () -> write.get().getState() == Thread.State.WAITING);
            written(0);
        }, () -> delayed.deleted(campaign));

        write.get().join();
        written(0);
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void whatIsOnlyBusyWaitsTogether_andIsNotLookedFor() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        doThrow(new CannotAcquireLockException("locked")).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false), npc(other)));

        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER + 1; i++) {
            assertThat(delayed.writeNow(campaign)).isFalse();
        }

        assertThat(written(DelayedWrites.ISOLATE_AFTER + 1)).allMatch(batch -> batch.size() == 2);
    }

    /** The commit holds the campaign's turn, so it waits for a lock once, not once for each thing. */
    @Test
    void whenAnotherTransactionHasARow_theCommitLeavesOutTheRestAtOnce() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        doThrow(new CannotAcquireLockException("locked")).when(writer).writeOrLeave(any(), any());
        List<Change> later = IntStream.range(0, 5).mapToObj(i -> npc(new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, "Orc " + i, 0, 0, "#000", null, null))).toList();

        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(), later);
        delayed.committed(campaign);

        assertThat(tried(1)).hasSize(1);
        assertThat(delayed.unwritten()).isEqualTo(5);
    }

    @Test
    void stoppingWhileOneCampaignIsBusy_theOthersAreWritten() {
        UUID busy = UUID.randomUUID();
        doAnswer(invocation -> {
            now.addAndGet(2_000);
            if (busy.equals(invocation.getArgument(0))) {
                throw new CannotAcquireLockException("locked");
            }
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.changed(busy, List.of(moved(0, false)));
        List<UUID> others = Stream.generate(UUID::randomUUID).limit(4).toList();
        others.forEach(id -> delayed.changed(id, List.of(moved(1, false))));

        delayed.stop();

        assertThat(others).noneMatch(delayed::hasUnwritten);
        assertThat(delayed.hasUnwritten(busy)).isTrue();
    }

    @Test
    void whenTheDatabaseGoesAwayWhileTheRefusedAreLookedFor_theRestIsNotTried() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        doThrow(new IllegalStateException("refused")).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false), npc(other)));
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        doThrow(new IllegalStateException("refused"))
                .doThrow(new DataAccessResourceFailureException("no connection"))
                .when(writer).writeOrLeave(any(), any());

        assertThat(delayed.writeNow(campaign)).isFalse();

        assertThat(tried(2)).extracting(List::size).containsExactly(2, 1);
        assertThat(delayed.unwritten()).isEqualTo(2);
        assertThat(transactions.commits).hasValue(0);
    }

    /** Each try takes as long as the wait for a connection: one for every campaign would outlast the time to stop in. */
    @Test
    void stoppingWhileTheDatabaseIsAway_onlyOneCampaignIsTriedAtATime_andAllAreSaved() throws IOException {
        doAnswer(_ -> {
            now.addAndGet(3_000);
            throw new DataAccessResourceFailureException("no connection");
        }).when(writer).write(any(), any(), anyBoolean());
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        for (int i = 0; i < 20; i++) {
            delayed.changed(UUID.randomUUID(), List.of(moved(i, false)));
        }
        long began = now.get();

        delayed.stop();

        assertThat(now.get() - began).isLessThan(20_000);
        try (var files = Files.list(unwrittenDir)) {
            assertThat(Files.readString(files.findFirst().orElseThrow()).split("\"campaign\"")).hasSize(21);
        }
        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
    }

    @Test
    void whatComesAfterSomethingRefusedWaitsNoLongerThanWithoutIt() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(bad)));
        for (int i = 0; i < 12; i++) {
            delayed.writeNow(campaign);
        }

        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(30_000);
        delayed.tick();

        assertThat(delayed.unwritten()).as("the refused one").isEqualTo(1);
    }

    /** The database that is away for one campaign's changes may only be so for these. */
    @Test
    void stopping_theNextTryBeginsAfterTheCampaignWhoseChangesDidNotReachTheDatabase() {
        UUID away = UUID.randomUUID();
        doAnswer(invocation -> {
            now.addAndGet(1_000);
            if (away.equals(invocation.getArgument(0))) {
                throw new DataAccessResourceFailureException("no connection");
            }
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.changed(away, List.of(moved(0, false)));
        List<UUID> others = Stream.generate(UUID::randomUUID).limit(4).toList();
        others.forEach(id -> delayed.changed(id, List.of(moved(1, false))));

        delayed.stop();

        assertThat(others).noneMatch(delayed::hasUnwritten);
        assertThat(delayed.hasUnwritten(away)).isTrue();
    }

    @Test
    void whatIsStillBeingWrittenWhenTheServerStopsIsSavedToo() throws Exception {
        DelayedWrites delayed = new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), unwrittenDir, null, null),
                () -> now.addAndGet(5_000));
        CountDownLatch writing = new CountDownLatch(1);
        CountDownLatch answered = new CountDownLatch(1);
        doAnswer(_ -> {
            writing.countDown();
            answered.await();
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.later(campaign, line(1));
        Thread hangs = Thread.ofPlatform().start(() -> delayed.writeNow(campaign));
        writing.await();
        try {
            delayed.stop();

            try (var files = Files.list(unwrittenDir)) {
                Path saved = files.findFirst().orElseThrow();
                assertThat(Files.readString(saved)).contains(token.getId().toString())
                        .contains("insert into fight_log_line");
                if (Files.getFileStore(saved).supportsFileAttributeView(PosixFileAttributeView.class)) {
                    assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(saved)))
                            .isEqualTo("rw-------");
                }
            }
        } finally {
            answered.countDown();
            hangs.join();
        }
        assertThat(transactions.commits).as("the file does not name that save: it could not be put back").hasValue(0);
        assertThat(delayed.hasUnwritten(campaign)).isTrue();
    }

    @Test
    void theWritersTransactionWaitsOnlySoLongForALock_andForAnAnswer() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.changed(campaign, List.of(moved(1, false)));

        delayed.writeNow(campaign);

        InOrder limits = inOrder(writer);
        limits.verify(writer).waitForAnswers(DelayedWrites.ANSWER_WAITS_MS);
        limits.verify(writer).waitBrieflyForLocks();
        limits.verify(writer).write(any(), any(), anyBoolean());
    }

    @Test
    void aCampaignThatWasNotMadeAfterAllLeavesNothingBehind() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.startCommit(campaign);
        delayed.notCommitted(campaign);

        assertThat(delayed).extracting("waiting").asInstanceOf(InstanceOfAssertFactories.MAP).isEmpty();
    }

    private static Change npc(Token token) {
        return new Change(Kinds.TOKEN, token.getId(), Kinds.TOKEN.toStored().apply(token), false);
    }

    private static Change change(GameMap map) {
        return new Change(Kinds.GAME_MAP, map.getId(), Kinds.GAME_MAP.toStored().apply(map), false);
    }

    /** What was tried within a transaction that goes on without it when it is refused, each time. */
    @SuppressWarnings("unchecked")
    private List<List<Change>> tried(int times) {
        ArgumentCaptor<Collection<Change>> captor = ArgumentCaptor.forClass(Collection.class);
        verify(writer, times(times)).writeOrLeave(any(), captor.capture());
        return captor.getAllValues().stream().map(c -> (List<Change>) new ArrayList<>(c)).toList();
    }

    /** The database refuses whatever is written with the thing, by itself and in a transaction that goes on. */
    private void refuse(UUID id, RuntimeException why) {
        Answer<List<Change>> refusal = invocation -> {
            Collection<Change> changes = invocation.getArgument(1);
            if (changes.stream().anyMatch(c -> c.id().equals(id))) {
                throw why;
            }
            return List.of();
        };
        doAnswer(refusal).when(writer).write(any(), any(), anyBoolean());
        doAnswer(refusal).when(writer).writeOrLeave(any(), any());
    }

    /** A commit that writes at once, with these changes that need not be. */
    private void commit(DelayedWrites delayed, Change... later) {
        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(), List.of(later));
        delayed.committed(campaign);
    }

    /** Another campaign's rows have the ids of these: the writer leaves them out, however they are written. */
    private void taken(Set<UUID> ids) {
        Answer<List<Change>> leaves = invocation -> invocation.<Collection<Change>>getArgument(1).stream()
                .filter(change -> ids.contains(change.id())).toList();
        doAnswer(leaves).when(writer).write(any(), any(), anyBoolean());
        doAnswer(leaves).when(writer).writeOrLeave(any(), any());
    }

    /** All are left out in one step, however many, and the others are written in it. */
    @ParameterizedTest
    @ValueSource(ints = {1, 2})
    void manyWhoseIdsAnotherCampaignHasWaitAtOnce_andTheOthersAreWritten(int oneIn, CapturedOutput output) {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        List<Change> many = IntStream.range(0, 1_000).mapToObj(i -> npc(new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, "Orc " + i, 0, 0, "#000", null, null))).toList();
        Set<UUID> ids = IntStream.range(0, 1_000).filter(i -> i % oneIn == 0).mapToObj(i -> many.get(i).id())
                .collect(Collectors.toSet());
        taken(ids);
        delayed.changed(campaign, many);

        assertThat(delayed.writeNow(campaign)).isFalse();
        assertThat(delayed.unwritten()).as("the others are written the first time").isEqualTo(ids.size());
        assertThat(delayed.writeNow(campaign)).isFalse();
        commit(delayed, moved(1, false));

        assertThat(delayed.unwritten()).isEqualTo(ids.size());
        assertThat(written(1).getFirst()).hasSize(1_000);
        assertThat(tried(2)).as("the second save, and the commit, which tries its own only").extracting(List::size)
                .containsExactly(ids.size(), 1);
        assertThat(transactions.rollbacks).hasValue(0);
        assertThat(output.getAll().lines().filter(line -> line.contains(" ERROR ") || line.startsWith("\tat ")))
                .singleElement().asString().contains(ids.size() + " changes of campaign " + campaign);

        taken(Set.of());
        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
    }

    @Test
    void aCommitLeavesOutWhatAnotherCampaignHasTheIdOf() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        taken(Set.of(token.getId()));

        commit(delayed, moved(1, false));

        assertThat(delayed.unwritten()).isEqualTo(1);
        assertThat(delayed.failing(1)).isEqualTo(1);
        delayed.tick();
        written(0); // tried again a little later only
        now.addAndGet(5_000);
        taken(Set.of());
        delayed.tick();
        assertThat(delayed.unwritten()).isZero();
    }

    /** Runs {@code meanwhile} while another thread commits to the campaign, which then ends with {@code end}. */
    private void whileCommitting(DelayedWrites delayed, Runnable meanwhile, Runnable end) throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch over = new CountDownLatch(1);
        Thread commit = Thread.ofVirtual().start(() -> {
            delayed.startCommit(campaign);
            started.countDown();
            try {
                over.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            end.run();
        });
        started.await();
        try {
            meanwhile.run();
        } finally {
            over.countDown();
            commit.join();
        }
    }

    @Test
    void whileTheDatabaseCannotBeReached_theChangesWaitTogether_andAreWrittenOnceItCan() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false),
                new Change(Kinds.TOKEN, other.getId(), Kinds.TOKEN.toStored().apply(other), false)));

        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER + 2; i++) {
            assertThat(delayed.writeNow(campaign)).isFalse();
        }

        assertThat(written(DelayedWrites.ISOLATE_AFTER + 2)).as("never looked for").allMatch(batch -> batch.size() == 2);
        assertThat(delayed.unwritten()).isEqualTo(2);
        assertThat(delayed.failing(DelayedWrites.ISOLATE_AFTER)).as("the health says so").isEqualTo(1);

        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.failing(1)).isZero();
    }

    private static Instant at(long millis) {
        return Instant.ofEpochMilli(millis);
    }

    @Test
    void whatWaitsTooLongIsUnsavedSinceItsOldestChange_untilAllOfItIsWritten() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Duration minute = Duration.ofMinutes(1);
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false)));
        long first = now.get();
        now.addAndGet(59_999);
        delayed.tick();
        delayed.changed(campaign, List.of(moved(2, false)));
        assertThat(delayed.unsavedFor(minute)).isEmpty();

        now.addAndGet(1);
        assertThat(delayed.unsavedFor(minute)).containsExactly(Map.entry(campaign, at(first)));

        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.unsavedFor(Duration.ZERO)).isEmpty();

        now.addAndGet(3_600_000);
        delayed.changed(campaign, List.of(moved(3, false)));
        assertThat(delayed.unsavedFor(Duration.ZERO)).as("not since the save an hour ago")
                .containsExactly(Map.entry(campaign, at(now.get())));
    }

    @Test
    void whatIsBeingWrittenIsNotSavedYet() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        long first = now.get();
        delayed.changed(campaign, List.of(moved(1, false)));
        List<Map<UUID, Instant>> meanwhile = new ArrayList<>();
        doAnswer(_ -> {
            now.addAndGet(1_000);
            delayed.changed(campaign, List.of(moved(2, false)));
            meanwhile.add(delayed.unsavedFor(Duration.ZERO));
            return List.of();
        }).doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());

        delayed.writeNow(campaign);

        assertThat(meanwhile).containsExactly(Map.of(campaign, at(first)));
        assertThat(delayed.unsavedFor(Duration.ZERO)).isEmpty();
    }

    /** One change the database refuses would otherwise be a warning for good, though all else is saved. */
    @Test
    void whatTheDatabaseRefusesDoesNotCount_andWhatComesAfterItCountsFromItsOwnTime() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        refuse(other.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(other), moved(1, false)));
        for (int i = 0; i <= DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        assertThat(delayed.unwritten()).isEqualTo(1);
        assertThat(delayed.unsavedFor(Duration.ZERO)).isEmpty();

        now.addAndGet(3_600_000);
        delayed.writeNow(campaign); // the refused one is tried again now and then
        long saved = now.get();
        now.addAndGet(2_000);
        delayed.changed(campaign, List.of(moved(2, false)));
        assertThat(delayed.unsavedFor(Duration.ofSeconds(3))).as("not since the refused one, an hour old").isEmpty();
        assertThat(delayed.unsavedFor(Duration.ZERO)).containsExactly(Map.entry(campaign, at(saved)));

        delayed.changed(campaign, List.of(npc(other)));
        delayed.writeNow(campaign);
        assertThat(delayed.unsavedFor(Duration.ZERO)).as("refused again").isEmpty();
    }

    @Test
    void theLogsCountToo_untilTheLastLineIsSent() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        long first = now.get();
        for (int i = 0; i <= DelayedWrites.STATEMENTS_AT_ONCE; i++) {
            delayed.later(campaign, line(i));
        }
        now.addAndGet(1_000);

        delayed.tick();
        assertThat(delayed.unwritten()).as("more than go at once").isEqualTo(1);
        assertThat(delayed.unsavedFor(Duration.ZERO)).containsExactly(Map.entry(campaign, at(first)));

        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.unsavedFor(Duration.ZERO)).isEmpty();
    }

    @Test
    void onceTheDatabaseIsBackWhatWaitedForItIsWritten_ratherThanWhenItWasToBeTriedNext() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(5_000);
        for (int i = 0; i < 8; i++) {
            delayed.writeNow(campaign);
        }
        doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
        now.addAndGet(5_000);
        delayed.tick();
        assertThat(delayed.unwritten()).as("tried again later").isEqualTo(1);

        delayed.databaseIsBack();
        delayed.tick();

        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void aRefusalAfterTheDatabaseWasAwayIsLookedFor() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        delayed.changed(campaign, List.of(moved(1, false), npc(other)));
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        refuse(other.getId(), new IllegalStateException("refused"));

        delayed.writeNow(campaign); // the whole batch once more: the last failure was the database being away
        tried(0);
        delayed.writeNow(campaign);

        assertThat(written(DelayedWrites.ISOLATE_AFTER + 1)).allMatch(batch -> batch.size() == 2);
        assertThat(delayed.unwritten()).isEqualTo(1);
    }

    private static LaterWrite line(int n) {
        return LaterWrite.of("insert into fight_log_line (fight_id, round) values (?, ?)", null, n);
    }

    @SuppressWarnings("unchecked")
    private List<List<LaterWrite>> sent(int times) {
        ArgumentCaptor<Collection<LaterWrite>> statements = ArgumentCaptor.forClass(Collection.class);
        verify(writer, times(times)).send(statements.capture());
        return statements.getAllValues().stream().map(List::copyOf).toList();
    }

    @Test
    void theLogsStatementsAreSentWithTheCampaignsNextSave_inTheirOrder_beforeItsRows() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.later(campaign, line(1));
        now.addAndGet(20_000);
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.later(campaign, line(2));

        assertThat(delayed.unwritten()).isEqualTo(3);
        assertThat(delayed.hasUnwritten(campaign)).isTrue();
        now.addAndGet(9_000);
        delayed.tick();
        verify(writer, never()).send(any());

        now.addAndGet(1_000); // 30 s after the first of them
        delayed.tick();

        InOrder order = inOrder(writer);
        order.verify(writer).send(List.of(line(1), line(2)));
        order.verify(writer).write(eq(campaign), any(), eq(false));
        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
    }

    @Test
    void statementsAloneAreSentToo_andAtOnceWhenThereIsNoDelay() {
        DelayedWrites delayed = delayed(Duration.ZERO);

        delayed.later(campaign, line(1));

        assertThat(sent(1)).containsExactly(List.of(line(1)));
        verify(writer, never()).write(any(), any(), anyBoolean());
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void statementsThatCouldNotBeSentWaitInFrontOfThoseThatCameMeanwhile() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new IllegalStateException("no")).when(writer).send(any());
        delayed.later(campaign, line(1));
        delayed.later(campaign, line(2));

        assertThat(delayed.writeNow(campaign)).isFalse();
        delayed.later(campaign, line(3));
        doNothing().when(writer).send(any());
        assertThat(delayed.writeNow(campaign)).isTrue();

        assertThat(sent(2).getLast()).containsExactly(line(1), line(2), line(3));
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void aCommitSendsTheStatementsThatWaitedFirst_andTheyWaitAgainInFrontWhenItDoesNotCommit() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.later(campaign, line(1));

        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(npc(token)), List.of());
        assertThat(delayed.hasUnwritten(campaign)).isTrue();
        delayed.later(campaign, line(2));
        delayed.notCommitted(campaign);
        assertThat(delayed.unwritten()).isEqualTo(2);
        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(npc(token)), List.of());
        delayed.committed(campaign);

        assertThat(delayed.unwritten()).isZero();
        InOrder order = inOrder(writer);
        order.verify(writer).sendOrLeave(List.of(line(1)));
        order.verify(writer).write(any(), any(), eq(true));
        order.verify(writer).sendOrLeave(List.of(line(1), line(2)));
        order.verify(writer).write(any(), any(), eq(true));
    }

    @Test
    void aStatementTheDatabaseRefusesIsDroppedByTheCommitThatFindsIt_andTheOthersAreSent() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        IntStream.rangeClosed(1, 4).forEach(n -> delayed.later(campaign, line(n)));
        refuseLine(2, new DataIntegrityViolationException("its fight is gone"));

        commit(delayed, moved(1, false));

        assertThat(delayed.unwritten()).isZero();
        verify(writer).sendOrLeave(List.of(line(1)));
        verify(writer).sendOrLeave(List.of(line(3), line(4)));
        assertThat(tried(1).getFirst()).extracting(Change::id).containsExactly(token.getId());
    }

    @Test
    void whenAnotherTransactionHasARowOfTheLogs_theCommitLeavesAllTheRestAtOnce() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.later(campaign, line(1));
        delayed.later(campaign, line(2));
        doThrow(new CannotAcquireLockException("locked")).when(writer).sendOrLeave(any());

        commit(delayed, moved(1, false));

        verify(writer, times(1)).sendOrLeave(any());
        tried(0);
        assertThat(delayed.unwritten()).isEqualTo(3);
    }

    @Test
    void lookedFor_aStatementTheDatabaseRefusesIsDropped_andAfterOneThatFailsOtherwiseTheRestWait() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new IllegalStateException("no")).when(writer).send(any());
        IntStream.rangeClosed(1, 4).forEach(n -> delayed.later(campaign, line(n)));
        delayed.changed(campaign, List.of(moved(1, false)));
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            assertThat(delayed.writeNow(campaign)).isFalse();
        }
        doAnswer(invocation -> {
            Collection<LaterWrite> statements = invocation.getArgument(0);
            if (statements.contains(line(2))) {
                throw new DataIntegrityViolationException("its fight is gone");
            }
            if (statements.contains(line(3))) {
                throw new IllegalStateException("no");
            }
            return null;
        }).when(writer).sendOrLeave(any());

        assertThat(delayed.writeNow(campaign)).isFalse();

        verify(writer).sendOrLeave(List.of(line(1)));
        verify(writer, never()).sendOrLeave(List.of(line(4)));
        assertThat(tried(1).getFirst()).hasSize(1);
        assertThat(delayed.unwritten()).as("the third and the fourth").isEqualTo(2);

        doNothing().when(writer).sendOrLeave(any());
        assertThat(delayed.writeNow(campaign)).isTrue();
        verify(writer, times(2)).sendOrLeave(List.of(line(3), line(4)));
        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.failing(1)).isZero();
    }

    /** The logs are read by one dialog, which needs none of the campaign's rows. */
    @Test
    void forAReaderOfTheLogsOnlyTheirStatementsAreSent() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        assertThat(delayed.sendLogs(campaign)).isTrue();
        assertThat(delayed.logsWait(campaign)).isFalse();
        delayed.changed(campaign, List.of(moved(1, false)));
        assertThat(delayed.sendLogs(campaign)).as("there are none").isTrue();
        assertThat(delayed.logsWait(campaign)).isFalse();
        verify(writer, never()).sendOrLeave(any());
        delayed.later(campaign, line(1));
        assertThat(delayed.logsWait(campaign)).isTrue();

        assertThat(delayed.sendLogs(campaign)).isTrue();
        assertThat(delayed.logsWait(campaign)).isFalse();

        verify(writer).waitForAnswers(DelayedWrites.ANSWER_WAITS_MS);
        verify(writer).sendOrLeave(List.of(line(1)));
        written(0);
        assertThat(delayed.unwritten()).as("the token").isEqualTo(1);
        now.addAndGet(30_000);
        delayed.tick();
        written(1);
        verify(writer, never()).send(any());
    }

    /** Who deletes some of the logs in the database misses what is sent later: it would be there again. */
    @Test
    void whoChangesTheLogsIsToldWhetherAllOfThemWereSent() throws Exception {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        assertThat(delayed.sendAllLogs(campaign)).as("nothing waits").isTrue();
        delayed.later(campaign, line(1));
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer).sendOrLeave(any());
        assertThat(delayed.sendAllLogs(campaign)).isFalse();
        delayed.startCommit(campaign);
        assertThat(delayed.sendAllLogs(campaign)).as("a commit under way here may not be through").isFalse();
        delayed.notCommitted(campaign);

        doNothing().when(writer).sendOrLeave(any());
        assertThat(delayed.sendAllLogs(campaign)).as("at once, however lately it failed").isTrue();
        verify(writer, times(2)).sendOrLeave(List.of(line(1)));
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void manyStatementsAreSentInSeveralTransactions_andTheChangesWithTheFirst() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        int count = DelayedWrites.STATEMENTS_AT_ONCE * 2 + 1;
        IntStream.range(0, count).forEach(n -> delayed.later(campaign, line(n)));
        delayed.changed(campaign, List.of(moved(1, false)));

        assertThat(delayed.writeNow(campaign)).isTrue();

        assertThat(sent(21).stream().flatMap(List::stream)).containsExactlyElementsOf(
                IntStream.range(0, count).mapToObj(DelayedWritesTests::line).toList());
        written(1);
        assertThat(transactions.commits).hasValue(3);
        assertThat(delayed.unwritten()).isZero();
    }

    /** It holds the campaign's turn: the writer sends the rest afterwards. */
    @Test
    void aCommitSendsOnlyAsManyStatementsAsGoAtOnce() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        IntStream.rangeClosed(0, DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(campaign, line(n)));

        commit(delayed, moved(1, false));

        assertThat(delayed.unwritten()).isEqualTo(1);
        now.addAndGet(30_000);
        delayed.tick();
        assertThat(sent(1).getFirst()).containsExactly(line(DelayedWrites.STATEMENTS_AT_ONCE));
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void ofTheLogsOnlySoMuchIsKept_ofOneCampaignAndOfAll_untilItIsSent() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        LaterWrite big = LaterWrite.of("insert into dice_roll (roll) values (?)", "d".repeat(100_000));
        int ofOne = (int) (DelayedWrites.LOGS_OF_ONE / big.bytes());
        int ofAll = (int) (DelayedWrites.LOGS_OF_ALL / big.bytes());
        int ofEach = (int) (DelayedWrites.LOGS_OF_EACH / big.bytes());
        IntStream.range(0, ofOne + 5).forEach(_ -> delayed.later(campaign, big));
        assertThat(delayed.unwritten()).isEqualTo(ofOne);

        List<UUID> others = Stream.generate(UUID::randomUUID).limit(ofAll / ofOne + 1).toList();
        others.forEach(other -> IntStream.range(0, ofOne).forEach(_ -> delayed.later(other, big)));
        int full = delayed.unwritten();
        assertThat(full).isBetween(ofAll, ofAll + 2 * ofEach);
        UUID quiet = UUID.randomUUID();
        IntStream.range(0, ofOne).forEach(_ -> delayed.later(quiet, big));
        assertThat(delayed.unwritten()).as("each keeps some, however much the others have")
                .isEqualTo(full + ofEach);
        delayed.deleted(quiet);
        delayed.changed(campaign, List.of(moved(1, false)));
        assertThat(delayed.unwritten()).as("the play state is always kept").isEqualTo(full + 1);

        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.unwritten()).isEqualTo(full - ofOne);
        IntStream.range(0, ofOne - ofEach).forEach(_ -> delayed.later(campaign, big));
        assertThat(delayed.unwritten()).as("what was sent does not count").isEqualTo(full - ofEach);
        delayed.deleted(campaign);
        UUID another = UUID.randomUUID();
        IntStream.range(0, ofOne - ofEach).forEach(_ -> delayed.later(another, big));
        assertThat(delayed.unwritten()).as("nor do a deleted campaign's").isEqualTo(full - ofEach);
    }

    /** Else a few members who roll as fast as they may fill the room, and the others' lines are not kept. */
    @Test
    void asSoonAsATransactionsWorthOfTheLogsWaits_itIsWritten_butNotSoonerAfterAFailure() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        LaterWrite big = LaterWrite.of("insert into dice_roll (roll) values (?)", "d".repeat(100_000));
        int count = DelayedWrites.STATEMENT_BYTES_AT_ONCE / big.bytes();
        IntStream.range(0, count).forEach(_ -> delayed.later(campaign, big));
        now.addAndGet(1_000);
        delayed.tick();
        assertThat(delayed.unwritten()).as("not yet").isEqualTo(count);
        delayed.later(campaign, big);
        doThrow(new DataAccessResourceFailureException("no connection")).doNothing().when(writer).send(any());

        delayed.tick();
        delayed.tick();
        sent(1);
        assertThat(delayed.unwritten()).isEqualTo(count + 1);
        now.addAndGet(1_000);
        delayed.tick();

        assertThat(delayed.unwritten()).isZero();
        IntStream.range(0, DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(campaign, line(n)));
        delayed.tick();
        assertThat(delayed.unwritten()).as("as many as go at once").isZero();
    }

    @Test
    void theWriterIsWokenOnceWhenTheLogsWouldPileUp() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        ScheduledExecutorService thread = mock(ScheduledExecutorService.class);
        ArgumentCaptor<Runnable> woken = ArgumentCaptor.forClass(Runnable.class);
        delayed.start(thread);

        IntStream.range(1, DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(campaign, line(n)));
        verify(thread, never()).execute(any());
        delayed.later(campaign, line(0));
        delayed.later(campaign, line(0));

        verify(thread, times(1)).execute(woken.capture());
        woken.getValue().run();
        assertThat(delayed.unwritten()).as("but for one batch").isEqualTo(1);
        IntStream.range(1, DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(campaign, line(n)));
        verify(thread, times(2)).execute(any());
    }

    /** Else somebody with many campaigns of their own, none of which has much, fills the room of all. */
    @Test
    void theLogsOfManyCampaignsAreWrittenOnceTheyPileUpTogether() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        ScheduledExecutorService thread = mock(ScheduledExecutorService.class);
        delayed.start(thread);
        LaterWrite big = LaterWrite.of("insert into dice_roll (roll) values (?)", "d".repeat(100_000));
        int enough = (int) (DelayedWrites.LOGS_OF_ALL / 2 / big.bytes()) + 1;
        delayed.changed(campaign, List.of(moved(1, false)));

        IntStream.range(1, enough).forEach(_ -> delayed.later(UUID.randomUUID(), big));
        delayed.tick();
        verify(thread, never()).execute(any());
        verify(writer, never()).send(any());
        delayed.later(UUID.randomUUID(), big);
        verify(thread).execute(any());
        delayed.tick();

        assertThat(delayed.unwritten()).as("one went, so the rest no longer pile up; the token waits too")
                .isEqualTo(enough);
        verify(writer).send(List.of(big));
        written(0);
    }

    @Test
    void howMuchTheLogsOfAllMayTakeIsAsTheServerIsTold() {
        long room = 16L * 1024 * 1024;
        DelayedWrites delayed = new DelayedWrites(writer, transactions, store, order, new StoreProperties(
                Duration.ofSeconds(30), null, unwrittenDir, null, DataSize.ofBytes(room)), now::get);
        ScheduledExecutorService thread = mock(ScheduledExecutorService.class);
        delayed.start(thread);
        LaterWrite big = LaterWrite.of("insert into dice_roll (roll) values (?)", "d".repeat(100_000));
        int ofAll = (int) (room / big.bytes());

        IntStream.range(0, ofAll / 2).forEach(_ -> delayed.later(UUID.randomUUID(), big));
        verify(thread, never()).execute(any());
        delayed.later(UUID.randomUUID(), big);
        verify(thread).execute(any());

        IntStream.range(0, 3 * ofAll).forEach(_ -> delayed.later(UUID.randomUUID(), big));
        assertThat(delayed.unwritten()).as("twice that, however many campaigns").isEqualTo((int) (2 * room / big.bytes()));
    }

    /** They wait for the database, which takes them, not for the campaign's changes, which it refuses. */
    @Test
    void whileSomethingOfTheCampaignIsRefused_itsLogsDoNotPileUp() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(bad)));
        delayed.writeNow(campaign);
        IntStream.range(0, 2 * DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(campaign, line(n)));

        delayed.tick();
        delayed.tick();

        assertThat(delayed.unwritten()).as("the refused one").isEqualTo(1);
        written(1);
        verify(writer, times(20)).sendOrLeave(any());
        IntStream.range(0, DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(campaign, line(n)));
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer).sendOrLeave(any());
        delayed.tick();
        delayed.tick();
        verify(writer, times(21)).sendOrLeave(any());
    }

    @Test
    void whatRollsMayFillLeavesRoomForTheFights() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        LaterWrite big = LaterWrite.of("insert into dice_roll (roll) values (?)", "d".repeat(100_000));
        int ofOne = (int) (DelayedWrites.LOGS_OF_ONE / big.bytes());
        int ofRolls = (int) (DelayedWrites.LOGS_OF_ONE * 3 / 4 / big.bytes());

        assertThat(IntStream.range(0, ofOne).filter(_ -> delayed.laterRoll(campaign, big)).count())
                .isEqualTo(ofRolls);
        assertThat(delayed.later(campaign, line(1))).isTrue();
        assertThat(IntStream.range(0, ofOne).filter(_ -> delayed.later(campaign, big)).count())
                .isEqualTo(ofOne - ofRolls);
    }

    @Test
    void howeverManyCampaignsThereAre_theLogsHaveALimit() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        LaterWrite big = LaterWrite.of("insert into dice_roll (roll) values (?)", "d".repeat(100_000));
        int atMost = (int) (2 * DelayedWrites.LOGS_OF_ALL / big.bytes());

        for (int i = 0; i < atMost; i++) {
            UUID other = UUID.randomUUID();
            IntStream.range(0, 10).forEach(_ -> delayed.later(other, big));
        }

        assertThat(delayed.unwritten()).isEqualTo(atMost);
        assertThat(delayed.later(campaign, big)).isFalse();
        UUID filler = UUID.randomUUID();
        assertThat(IntStream.range(0, 1_000).filter(n -> delayed.later(filler, line(n))).count())
                .as("what was left of the room").isLessThan(1_000);
        LaterWrite roll = LaterWrite.of("insert into dice_roll (roll) values (?)", "d".repeat(1_500));
        assertThat(IntStream.range(0, 100).filter(_ -> delayed.laterRoll(campaign, roll)).count())
                .as("a table that has rolled little").isEqualTo(DelayedWrites.LOGS_ALWAYS * 3 / 4 / roll.bytes());
        assertThat(delayed.later(campaign, line(1))).as("its fight").isTrue();
    }

    /** A statement of theirs that takes long, whatever makes it so, holds up its own campaign's logs, not the others. */
    @Test
    void aTurnSpendsOnlySoLongOnTheLogs_andTheChangesGoWithIt() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        doAnswer(_ -> now.addAndGet(600)).when(writer).send(any());
        IntStream.range(0, 500).forEach(n -> delayed.later(campaign, line(n)));
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(30_000);

        delayed.tick();

        assertThat(sent(2)).extracting(List::size).containsExactly(100, 100);
        written(1);
        assertThat(delayed.unwritten()).isEqualTo(300);
        assertThat(delayed.failing(1)).as("no failure").isZero();
        delayed.tick();
        delayed.tick();
        assertThat(sent(5).stream().flatMap(List::stream)).containsExactlyElementsOf(
                IntStream.range(0, 500).mapToObj(DelayedWritesTests::line).toList());
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void aCommitSpendsOnlySoLongOnTheLogs() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        doAnswer(_ -> now.addAndGet(600)).when(writer).sendOrLeave(any());
        IntStream.range(0, 500).forEach(n -> delayed.later(campaign, line(n)));

        commit(delayed, moved(1, false));

        verify(writer, times(2)).sendOrLeave(any());
        assertThat(tried(1).getFirst()).hasSize(1);
        assertThat(delayed.unwritten()).isEqualTo(300);
        assertThat(delayed.failing(1)).isZero();
    }

    @Test
    void theCampaignWhoseTurnTakesTheLeastGoesFirst_byWhatItTookAndByHowMuchThereIs() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.tick(); // forgets idle ones not again so soon
        UUID slow = UUID.randomUUID();
        UUID large = UUID.randomUUID();
        List<UUID> order = new ArrayList<>();
        doAnswer(invocation -> {
            now.addAndGet(invocation.getArgument(0).equals(slow) ? 100 : 1);
            order.add(invocation.getArgument(0));
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(slow, List.of(moved(1, false)));
        now.addAndGet(5_000);
        delayed.tick();
        order.clear();
        List<UUID> others = Stream.generate(UUID::randomUUID).limit(20).toList();

        delayed.changed(slow, List.of(moved(1, false)));
        delayed.changed(large, IntStream.range(0, 2_000).mapToObj(_ -> npc(new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, "Orc", 0, 0, "#000", null, null))).toList());
        others.forEach(id -> delayed.changed(id, List.of(moved(1, false))));
        now.addAndGet(5_000);
        delayed.tick();

        assertThat(order).hasSize(22).endsWith(large, slow);
    }

    /** Else those that take less could keep it from the writer for as long as they go on. */
    @Test
    void aCampaignThatWaitedForTwiceTheDelayGoesFirst_andThenNotAgainBeforeTheOthers() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.tick(); // forgets idle ones not again so soon
        UUID large = UUID.randomUUID();
        List<UUID> others = Stream.generate(UUID::randomUUID).limit(20).toList();
        List<UUID> order = new ArrayList<>();
        doAnswer(invocation -> {
            now.addAndGet(600); // so that each tick writes one
            order.add(invocation.getArgument(0));
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        List<Change> many = IntStream.range(0, 100_000).mapToObj(_ -> npc(new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, "Orc", 0, 0, "#000", null, null))).toList();
        delayed.changed(large, many);
        others.forEach(id -> delayed.changed(id, List.of(moved(1, false))));
        now.addAndGet(5_000);

        for (int i = 0; i < 60 && !order.contains(large); i++) {
            others.forEach(id -> delayed.changed(id, List.of(moved(1, false))));
            delayed.tick();
        }
        assertThat(order.getLast()).isEqualTo(large);
        assertThat(order).as("after those that waited as long, each followed by one that has not")
                .hasSizeBetween(2, 42);

        delayed.changed(large, many);
        now.addAndGet(5_000);
        delayed.tick();
        assertThat(order.getLast()).as("one that waited for longer").isNotEqualTo(large);
    }

    /** Many that take long are late all the time; those that take little are not to wait for all of them. */
    @Test
    void afterALateCampaignTheOthersGetAsMuchTime() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.tick(); // forgets idle ones not again so soon
        List<UUID> dear = Stream.generate(UUID::randomUUID).limit(10).toList();
        List<UUID> quick = Stream.generate(UUID::randomUUID).limit(20).toList();
        List<UUID> order = new ArrayList<>();
        doAnswer(invocation -> {
            now.addAndGet(dear.contains(invocation.<UUID>getArgument(0)) ? 600 : 10);
            order.add(invocation.getArgument(0));
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        dear.forEach(id -> delayed.changed(id, List.of(moved(1, false))));
        now.addAndGet(5_000);
        quick.forEach(id -> delayed.changed(id, List.of(moved(1, false))));
        now.addAndGet(5_000);

        for (int i = 0; i < 20; i++) {
            delayed.tick();
        }

        assertThat(order).hasSize(30);
        assertThat(order.getFirst()).isIn(dear);
        assertThat(order.subList(1, 21)).containsExactlyInAnyOrderElementsOf(quick);
        assertThat(order.subList(21, 30)).as("the rest, as nobody else is due").isSubsetOf(dear);
    }

    /** What is left of its logs has waited since then too, and would have it go first each time. */
    @Test
    void aCampaignWithMoreLogsThanATurnTakesIsNotLateAgainAfterItsTurn() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.tick(); // forgets idle ones not again so soon
        UUID talkative = UUID.randomUUID();
        List<String> order = new ArrayList<>();
        doAnswer(_ -> {
            now.addAndGet(600);
            return order.add("logs");
        }).when(writer).send(any());
        doAnswer(_ -> {
            order.add("changes");
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        IntStream.range(0, 500).forEach(n -> delayed.later(talkative, line(n)));
        now.addAndGet(5_000);
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(5_000);

        delayed.tick();
        delayed.tick();

        assertThat(order).startsWith("logs", "logs", "changes");
    }

    @Test
    void atTheStopThoseThatTakeTheLeastGoFirst_howeverLongTheyWaited() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        UUID large = UUID.randomUUID();
        List<UUID> order = new ArrayList<>();
        doAnswer(invocation -> {
            order.add(invocation.getArgument(0));
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(large, IntStream.range(0, 2_000).mapToObj(_ -> npc(new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, "Orc", 0, 0, "#000", null, null))).toList());
        now.addAndGet(1);
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(20_000);

        delayed.stop();

        assertThat(order).containsExactly(campaign, large);
    }

    /** However many campaigns take long, one that takes little waits for the turn under way only. */
    @Test
    void theWriterLooksAnewWhoseTurnItIsAfterAWhile() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        ScheduledExecutorService thread = mock(ScheduledExecutorService.class);
        ArgumentCaptor<Runnable> woken = ArgumentCaptor.forClass(Runnable.class);
        delayed.start(thread);
        List<UUID> order = new ArrayList<>();
        UUID quick = UUID.randomUUID();
        List<UUID> slow = Stream.generate(UUID::randomUUID).limit(4).toList();
        slow.forEach(id -> delayed.changed(id, IntStream.range(0, 60).mapToObj(_ -> npc(new Token(campaign,
                UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null))).toList()));
        now.addAndGet(100);
        delayed.changed(quick, List.of(moved(1, false)));
        doAnswer(invocation -> {
            now.addAndGet(600);
            order.add(invocation.getArgument(0));
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        now.addAndGet(29_900); // the quick one is due in a moment

        delayed.tick();
        assertThat(order).hasSize(1).doesNotContain(quick);
        verify(thread).execute(woken.capture());
        woken.getValue().run();

        assertThat(order).hasSize(2).endsWith(quick);
    }

    /** Anybody can roll on and on while the database is away. */
    @Test
    void thatTheLogsHaveNoRoomIsSaidOnceInAWhile_forAllCampaigns(CapturedOutput output) {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        LaterWrite tooBig = LaterWrite.of("insert into dice_roll (roll) values (?)",
                "d".repeat((int) DelayedWrites.LOGS_OF_ONE));

        for (int i = 0; i < 5; i++) {
            delayed.later(UUID.randomUUID(), tooBig);
        }
        assertThat(output.getAll()).containsOnlyOnce("Too much of the logs");
        now.addAndGet(DelayedWrites.SAY_FULL_EVERY_MS);
        delayed.later(campaign, tooBig);

        assertThat(output.getAll().split("Too much of the logs")).hasSize(3);
    }

    /** One player who fills a fight's log does not keep the other tables from being saved. */
    @Test
    void aCampaignWithALongLogWritesOneTransactionATurn_andTheOthersTheirs() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        IntStream.range(0, 3 * DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(campaign, line(n)));
        List<UUID> others = Stream.generate(UUID::randomUUID).limit(3).toList();
        others.forEach(id -> delayed.changed(id, List.of(moved(1, false))));
        now.addAndGet(30_000);

        delayed.tick();

        assertThat(others).noneMatch(delayed::hasUnwritten);
        assertThat(delayed.unwritten()).isEqualTo(2 * DelayedWrites.STATEMENTS_AT_ONCE);
        delayed.tick();
        delayed.tick();
        assertThat(delayed.unwritten()).as("the rest, without waiting the delay again").isZero();
        assertThat(sent(30).stream().flatMap(List::stream)).containsExactlyElementsOf(
                IntStream.range(0, 3 * DelayedWrites.STATEMENTS_AT_ONCE).mapToObj(DelayedWritesTests::line).toList());
    }

    @Test
    void stopping_everybodysChangesGoBeforeAnybodysLogs_andTheTransactionsEndInTime() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        List<UUID> campaigns = Stream.generate(UUID::randomUUID).limit(4).toList();
        for (UUID id : campaigns) {
            IntStream.range(0, 5 * DelayedWrites.STATEMENTS_AT_ONCE).forEach(n -> delayed.later(id, line(n)));
            delayed.changed(id, List.of(moved(1, false)));
        }
        List<String> order = new ArrayList<>();
        doAnswer(_ -> {
            order.add("changes");
            return List.of();
        }).when(writer).write(any(), any(), anyBoolean());
        doAnswer(_ -> {
            now.addAndGet(1_000);
            return order.add("logs");
        }).when(writer).send(any());

        delayed.stop();

        assertThat(order).startsWith("changes", "changes", "changes", "changes", "logs")
                .as("a second each, until the time is up").hasSize(4 + 15);
        assertThat(transactions.timeouts).containsExactlyElementsOf(IntStream.concat(IntStream.of(15, 15, 15, 15),
                IntStream.iterate(15, left -> left - 1).limit(15)).boxed().toList());
        try (var files = Files.list(unwrittenDir)) {
            assertThat(files).as("the rest is saved").hasSize(1);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** Members of other campaigns who read their logs do not keep a game master from deleting theirs. */
    @Test
    void whoChangesTheLogsNeedsNoneOfTheReadersPlaces() throws Exception {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        CountDownLatch reading = new CountDownLatch(4);
        CountDownLatch over = new CountDownLatch(1);
        doAnswer(invocation -> {
            if (!invocation.getArgument(0).equals(List.of(line(1)))) {
                reading.countDown();
                over.await();
            }
            return null;
        }).when(writer).sendOrLeave(any());
        List<Thread> readers = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            UUID other = UUID.randomUUID();
            delayed.later(other, line(2));
            readers.add(Thread.ofPlatform().start(() -> delayed.sendLogs(other)));
        }
        assertThat(reading.await(10, TimeUnit.SECONDS)).isTrue();
        delayed.later(campaign, line(1));
        try {
            delayed.sendLogs(campaign);
            assertThat(delayed.hasUnwritten(campaign)).as("a reader has to wait").isTrue();

            assertThat(delayed.sendAllLogs(campaign)).isTrue();
        } finally {
            over.countDown();
            for (Thread reader : readers) {
                reader.join();
            }
        }
    }

    @Test
    void whatWasRefusedStaysKnownWhenTheLogsCannotBeSentForAReader() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(bad)));
        commit(delayed);
        tried(1);
        delayed.later(campaign, line(1));
        doThrow(new DataAccessResourceFailureException("no connection")).doNothing().when(writer).sendOrLeave(any());

        delayed.sendLogs(campaign);

        commit(delayed, moved(2, false));
        assertThat(tried(2).getLast()).extracting(Change::id).containsExactly(token.getId());
    }

    /** A member who reads the logs again and again does not keep the writer from its work. */
    @Test
    void whileTheRefusedAreLookedFor_aReaderOfTheLogsWaits() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token bad = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Bad", 0, 0, "#000", null, null);
        refuse(bad.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(bad), moved(1, false)));
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        AtomicReference<Thread> reader = new AtomicReference<>();
        doAnswer(invocation -> {
            if (reader.get() == null) {
                delayed.later(campaign, line(1));
                reader.set(Thread.ofPlatform().start(() -> delayed.sendAllLogs(campaign)));
                Waits.until("the reader to wait", () -> reader.get().getState() == Thread.State.TIMED_WAITING);
            }
            if (invocation.<Collection<Change>>getArgument(1).stream().anyMatch(c -> c.id().equals(bad.getId()))) {
                throw new IllegalStateException("refused");
            }
            return List.of();
        }).when(writer).writeOrLeave(any(), any());

        delayed.writeNow(campaign);

        assertThat(tried(3)).extracting(List::size).containsExactly(2, 1, 1);
    }

    @Test
    void whenTheLogsCannotBeSentForAReader_theyWaitInFront_andTheNextReadersDoNotTryForAWhile() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.later(campaign, line(1));
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer).sendOrLeave(any());

        assertThat(delayed.sendLogs(campaign)).isFalse();
        delayed.later(campaign, line(2));
        assertThat(delayed.sendLogs(campaign)).isFalse();

        verify(writer, times(1)).sendOrLeave(any());
        assertThat(delayed.unwritten()).isEqualTo(2);
        assertThat(delayed.failing(1)).as("the campaign's saves have not failed").isZero();

        doNothing().when(writer).sendOrLeave(any());
        now.addAndGet(DelayedWrites.LOGS_RETRY_MS);
        assertThat(delayed.sendLogs(campaign)).isTrue();
        verify(writer).sendOrLeave(List.of(line(1), line(2)));
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void aReaderOfTheLogsDoesNotWaitLongForWhoeverWritesTheCampaign() throws Exception {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.later(campaign, line(1));

        whileCommitting(delayed, () -> {
            assertThat(delayed.sendLogs(campaign)).isFalse();
            verify(writer, never()).sendOrLeave(any());
        }, () -> delayed.notCommitted(campaign));

        delayed.startCommit(campaign);
        assertThat(delayed.sendLogs(campaign)).as("the commit sends them itself").isFalse();
        assertThat(delayed.logsWait(campaign)).isTrue();
        verify(writer, never()).sendOrLeave(any());
        delayed.notCommitted(campaign);
        assertThat(delayed.unwritten()).isEqualTo(1);
    }

    /** Not in the database before their transaction has committed. */
    @Test
    void theLogsBeingSentStillWait() {
        DelayedWrites delayed = delayed(Duration.ofHours(1));
        delayed.later(campaign, line(1));
        List<Boolean> meanwhile = new ArrayList<>();
        doAnswer(_ -> {
            meanwhile.add(delayed.logsWait(campaign));
            meanwhile.add(delayed.sendLogs(campaign));
            return null;
        }).when(writer).send(any());

        assertThat(delayed.writeNow(campaign)).isTrue();

        assertThat(meanwhile).containsExactly(true, false);
        assertThat(delayed.logsWait(campaign)).isFalse();
    }

    private void refuseLine(int n, RuntimeException why) {
        doAnswer(invocation -> {
            if (invocation.<Collection<LaterWrite>>getArgument(0).contains(line(n))) {
                throw why;
            }
            return null;
        }).when(writer).sendOrLeave(any());
    }

    @Test
    void theStatementsOfADeletedCampaignAreDropped() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.later(campaign, line(1));

        delayed.deleted(campaign);

        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.writeNow(campaign)).isTrue();
        verify(writer, never()).send(any());
    }
}
