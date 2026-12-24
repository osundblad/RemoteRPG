package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.boot.health.contributor.Status;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doNothing;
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
class DelayedWritesTests {

    @TempDir
    Path unwrittenDir;

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final RowWriter writer = mock(RowWriter.class);
    private final CampaignLoader loader = mock(CampaignLoader.class);
    private final CampaignStore store = new CampaignStore(loader, mock(JdbcTemplate.class), now::get);
    private final CampaignOrder order = new CampaignOrder();
    private final FakeTransactions transactions = new FakeTransactions();
    private final UUID campaign = UUID.randomUUID();
    private final Token token = new Token(campaign, UUID.randomUUID(), TokenType.PC, "Hero", 0, 0, "#fff", null, null);

    private DelayedWrites delayed(Duration delay) {
        return new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(delay, Duration.ofMinutes(30), unwrittenDir), now::get);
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
        assertThat(transactions.commits).isEqualTo(1);
    }

    @Test
    void withoutADelayChangesAreWrittenOnceTheyCommit() {
        delayed(Duration.ZERO).changed(campaign, List.of(moved(1, false)));
        assertThat(written(1)).hasSize(1);
    }

    @Test
    void whatFailsWaitsAgainInFrontOfNewerChanges_andIsTriedAgainLater() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new IllegalStateException("database down")).doNothing().when(writer).write(any(), any(), anyBoolean());
        Change first = moved(1, true);
        delayed.changed(campaign, List.of(first));
        now.addAndGet(5_000);
        delayed.tick();
        assertThat(delayed.hasUnwritten(campaign)).isTrue();
        assertThat(transactions.rollbacks).isEqualTo(1);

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
        doAnswer(invocation -> {
            Collection<Change> changes = invocation.getArgument(1);
            if (changes.stream().anyMatch(c -> c.id().equals(bad.getId()))) {
                throw new IllegalStateException("refused");
            }
            return null;
        }).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(new Change(Kinds.TOKEN, bad.getId(), Kinds.TOKEN.toStored().apply(bad),
                false), moved(1, false)));

        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            assertThat(delayed.writeNow(campaign)).isFalse();
        }
        assertThat(delayed.unwritten()).isEqualTo(2); // the whole batch failed each time

        assertThat(delayed.writeNow(campaign)).isFalse();
        assertThat(delayed.unwritten()).isEqualTo(1);
        List<List<Change>> batches = written(DelayedWrites.ISOLATE_AFTER + 2);
        assertThat(batches.getLast()).extracting(Change::id).containsExactly(token.getId());
        assertThat(delayed.failing(DelayedWrites.ISOLATE_AFTER + 1)).isEqualTo(1); // the bad one still counts

        delayed.writeNow(campaign);
        assertThat(delayed.unwritten()).isEqualTo(1); // and keeps waiting, as before
        doNothing().when(writer).write(any(), any(), anyBoolean());
        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.hasUnwritten(campaign)).isFalse();
        assertThat(delayed.failing(1)).isZero();
    }

    @Test
    void writtenOneByOne_deletionsGoFirst_inTheOrderOfTheForeignKeys() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new IllegalStateException("database down")).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false), new Change(Kinds.TOKEN, UUID.randomUUID(), null, false),
                new Change(Kinds.WALL, UUID.randomUUID(), null, false)));
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        doNothing().when(writer).write(any(), any(), anyBoolean());

        assertThat(delayed.writeNow(campaign)).isTrue();
        List<List<Change>> batches = written(DelayedWrites.ISOLATE_AFTER + 3);
        List<Change> oneByOne = batches.subList(DelayedWrites.ISOLATE_AFTER, batches.size()).stream()
                .map(List::getFirst).toList();
        assertThat(oneByOne).extracting(Change::now).containsExactly(null, null, oneByOne.getLast().now());
        assertThat(oneByOne.getLast().id()).isEqualTo(token.getId());
        // Deletions go the kinds' order back: what points at others before what it points at.
        assertThat(Kinds.ALL.indexOf(oneByOne.get(0).kind())).isGreaterThan(Kinds.ALL.indexOf(oneByOne.get(1).kind()));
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

        doNothing().when(writer).write(any(), any(), anyBoolean());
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

    @Test
    void whatCannotBeWrittenWhenStoppingIsSavedAsJson() throws IOException {
        doThrow(new IllegalStateException("database down")).when(writer).write(any(), any(), anyBoolean());
        // Each look at the clock is twenty seconds on: the stop gives up after its first try.
        DelayedWrites delayed = new DelayedWrites(writer, transactions, store, order,
                new StoreProperties(Duration.ofHours(1), Duration.ofMinutes(30), unwrittenDir),
                () -> now.addAndGet(20_000));
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.later(campaign, LaterWrite.of("insert into dice_roll (id, roll) values (?, ?)", "a-roll", null));
        delayed.stop();

        try (var files = Files.list(unwrittenDir)) {
            List<Path> saved = files.toList();
            assertThat(saved).hasSize(1);
            assertThat(Files.readString(saved.getFirst())).contains("\"table\":\"token\"")
                    .contains(token.getId().toString()).contains(campaign.toString())
                    .contains("\"statement\":\"insert into dice_roll (id, roll) values (?, ?)\"")
                    .contains("\"values\":[\"a-roll\",null]");
        }
        doNothing().when(writer).write(any(), any(), anyBoolean());
    }

    @Test
    void aCommitTakesWhatWaitsWithIt_whatWaitedFirst_eachThingOnceWithWhatItIsNow() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        Change others = new Change(Kinds.TOKEN, other.getId(), Kinds.TOKEN.toStored().apply(other), false);
        delayed.changed(campaign, List.of(moved(1, true)));

        List<Change> all = delayed.intoCommit(campaign, List.of(others, moved(2, false)));

        assertThat(all).extracting(Change::id).containsExactly(token.getId(), other.getId());
        assertThat(((Rows.TokenRow) all.getFirst().now().row()).x()).isEqualTo(2);
        assertThat(all.getFirst().childrenChanged()).isTrue();
        assertThat(delayed.hasUnwritten(campaign)).as("until the commit is through").isTrue();
        now.addAndGet(60_000);
        delayed.tick();

        delayed.committed(campaign);

        assertThat(delayed.hasUnwritten(campaign)).isFalse();
        assertThat(delayed.unwritten()).isZero();
        verify(writer, never()).write(any(), any(), anyBoolean());
    }

    @Test
    void whatACommitTookWaitsAgainWhenItDidNotCommit_asLongAsItHad() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.changed(campaign, List.of(moved(1, false)));
        now.addAndGet(20_000);

        delayed.intoCommit(campaign, List.of(moved(2, false)));
        delayed.notCommitted(campaign);

        assertThat(delayed.unwritten()).isEqualTo(1);
        now.addAndGet(10_000);
        delayed.tick();
        Change written = written(1).getFirst().getFirst();
        assertThat(((Rows.TokenRow) written.now().row()).x()).as("as it was before the commit that failed").isEqualTo(1);
    }

    @Test
    void theEndOfACommitThatTookNothingIsNothing() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.committed(campaign);
        delayed.notCommitted(campaign);
        delayed.changed(campaign, List.of(moved(1, false)));

        delayed.committed(campaign);
        delayed.notCommitted(campaign);

        assertThat(delayed.unwritten()).isEqualTo(1);
    }

    @Test
    void whileACommitWritesACampaignsChanges_theWriterLeavesThemToIt_andAReaderWaitsOnlyBriefly() throws Exception {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        delayed.changed(campaign, List.of(moved(1, false)));
        CountDownLatch taken = new CountDownLatch(1);
        CountDownLatch end = new CountDownLatch(1);
        Thread commit = Thread.ofVirtual().start(() -> {
            delayed.intoCommit(campaign, List.of());
            taken.countDown();
            try {
                end.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            delayed.notCommitted(campaign);
        });
        taken.await();
        delayed.changed(campaign, List.of(moved(2, false)));
        now.addAndGet(5_000);

        delayed.tick();
        delayed.writeForReader(campaign);
        delayed.writeWaiting(Kinds.TOKEN);

        verify(writer, never()).write(any(), any(), anyBoolean());
        end.countDown();
        commit.join();
        delayed.tick();
        assertThat(((Rows.TokenRow) written(1).getFirst().getFirst().now().row()).x()).isEqualTo(2);
    }

    @Test
    void aReaderOfAKindsRowsHasTheCampaignsWrittenThatHaveOneWaiting() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        UUID withWall = UUID.randomUUID();
        Wall wall = new Wall(withWall, UUID.randomUUID(), 0, 0, 10, 0, WallKind.WALL);
        delayed.changed(campaign, List.of(moved(1, false)));
        delayed.changed(withWall, List.of(new Change(Kinds.WALL, wall.getId(), Kinds.WALL.toStored().apply(wall),
                false)));

        delayed.writeWaiting(Kinds.TOKEN);

        verify(writer).write(eq(campaign), any(), eq(false));
        verify(writer, never()).write(eq(withWall), any(), anyBoolean());
        assertThat(delayed.hasUnwritten(withWall)).isTrue();

        delayed.writeForReader(withWall);
        delayed.writeForReader(UUID.randomUUID()); // a campaign nothing waits of

        verify(writer).write(eq(withWall), any(), eq(false));
        assertThat(delayed.unwritten()).isZero();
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

        assertThat(written(DelayedWrites.ISOLATE_AFTER + 2)).as("never one by one").allMatch(batch -> batch.size() == 2);
        assertThat(delayed.unwritten()).isEqualTo(2);
        assertThat(delayed.failing(DelayedWrites.ISOLATE_AFTER)).as("the health says so").isEqualTo(1);

        doNothing().when(writer).write(any(), any(), anyBoolean());
        assertThat(delayed.writeNow(campaign)).isTrue();
        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.failing(1)).isZero();
    }

    @Test
    void aRefusalAfterTheDatabaseWasAwayIsLookedForOneByOne() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        delayed.changed(campaign, List.of(moved(1, false),
                new Change(Kinds.TOKEN, other.getId(), Kinds.TOKEN.toStored().apply(other), false)));
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        doThrow(new IllegalStateException("refused")).when(writer).write(any(), any(), anyBoolean());

        delayed.writeNow(campaign); // the whole batch once more: the last failure was the database being away
        delayed.writeNow(campaign);

        List<List<Change>> batches = written(DelayedWrites.ISOLATE_AFTER + 3);
        assertThat(batches.subList(0, DelayedWrites.ISOLATE_AFTER + 1)).allMatch(batch -> batch.size() == 2);
        assertThat(batches.subList(DelayedWrites.ISOLATE_AFTER + 1, batches.size())).allMatch(b -> b.size() == 1);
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
    void aCommitTakesTheStatementsThatWaitedToo_andTheyWaitAgainInFrontWhenItDoesNotCommit() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        delayed.later(campaign, line(1));
        assertThat(delayed.takenLater(campaign)).as("nothing is taken yet").isEmpty();

        delayed.intoCommit(campaign, List.of(moved(1, false)));

        assertThat(delayed.takenLater(campaign)).containsExactly(line(1));
        assertThat(delayed.hasUnwritten(campaign)).isTrue();
        delayed.later(campaign, line(2));
        delayed.notCommitted(campaign);
        assertThat(delayed.takenLater(campaign)).isEmpty();
        assertThat(delayed.unwritten()).isEqualTo(2);

        delayed.intoCommit(campaign, List.of(moved(1, false)));
        assertThat(delayed.takenLater(campaign)).containsExactly(line(1), line(2));
        delayed.committed(campaign);

        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.takenLater(UUID.randomUUID())).isEmpty();
    }

    @Test
    void oneByOne_aStatementTheDatabaseRefusesIsDropped_andAfterOneThatFailsOtherwiseTheRestWait() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        doThrow(new IllegalStateException("no")).when(writer).send(any());
        delayed.later(campaign, line(1));
        delayed.later(campaign, line(2));
        delayed.later(campaign, line(3));
        delayed.later(campaign, line(4));
        delayed.changed(campaign, List.of(moved(1, false)));
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            assertThat(delayed.writeNow(campaign)).isFalse();
        }
        doNothing().when(writer).send(any());
        doThrow(new DataIntegrityViolationException("its fight is gone")).when(writer).send(List.of(line(2)));
        doThrow(new IllegalStateException("no")).when(writer).send(List.of(line(3)));

        assertThat(delayed.writeNow(campaign)).isFalse();

        verify(writer).send(List.of(line(1)));
        verify(writer, never()).send(List.of(line(4)));
        verify(writer).write(eq(campaign), any(), eq(false));
        assertThat(delayed.unwritten()).as("the third and the fourth").isEqualTo(2);

        doNothing().when(writer).send(any());
        assertThat(delayed.writeNow(campaign)).isTrue();
        verify(writer, times(2)).send(List.of(line(3)));
        verify(writer).send(List.of(line(4)));
        assertThat(delayed.unwritten()).isZero();
        assertThat(delayed.failing(1)).isZero();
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
