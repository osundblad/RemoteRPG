package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.assertj.core.api.InstanceOfAssertFactories;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.boot.health.contributor.Status;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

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
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.stream.Stream;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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
        delayed.stop();

        try (var files = Files.list(unwrittenDir)) {
            List<Path> saved = files.toList();
            assertThat(saved).hasSize(1);
            assertThat(Files.readString(saved.getFirst())).contains("\"table\":\"token\"")
                    .contains(token.getId().toString()).contains(campaign.toString());
        }
        doNothing().when(writer).write(any(), any(), anyBoolean());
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
        List<Change> rest = triedInCommits(1).getFirst();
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

    @Test
    void whatWaitedOfAThingACommitWritesAtOnceIsWrittenWithIt() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(30));
        GameMap map = new GameMap(campaign, "Map", 0, true);
        map.setTurn(4);
        delayed.changed(campaign, List.of(change(map)));
        map.setRevealed(false);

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
        refuseInCommits(bad.getId(), new IllegalStateException("refused"));
        delayed.changed(campaign, List.of(npc(bad), moved(1, false)));

        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(), List.of());
        delayed.committed(campaign);

        assertThat(triedInCommits(3)).extracting(List::size).containsExactly(2, 1, 1);
        assertThat(delayed.unwritten()).as("the refused one").isEqualTo(1);
        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(), List.of(moved(2, false)));
        delayed.committed(campaign);
        assertThat(triedInCommits(4).getLast()).extracting(Change::id).containsExactly(token.getId());

        // Gone, it is nothing the database could refuse
        delayed.startCommit(campaign);
        delayed.writeInCommit(campaign, List.of(), List.of(new Change(Kinds.TOKEN, bad.getId(), null, false)));
        delayed.committed(campaign);
        assertThat(triedInCommits(6)).isNotEmpty();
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
            await(() -> write.get().getState() == Thread.State.WAITING);
            written(0);
        }, () -> delayed.deleted(campaign));

        write.get().join();
        written(0);
        assertThat(delayed.unwritten()).isZero();
    }

    @Test
    void whatIsOnlyBusyWaitsTogether_andIsNotLookedForOneByOne() {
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

        assertThat(triedInCommits(1)).hasSize(1);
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
            return null;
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
    void whenTheDatabaseGoesAwayWhileChangesAreWrittenOneByOne_theRestIsNotTried() {
        DelayedWrites delayed = delayed(Duration.ofSeconds(5));
        Token other = new Token(campaign, UUID.randomUUID(), TokenType.NPC, "Orc", 0, 0, "#000", null, null);
        doThrow(new IllegalStateException("refused")).when(writer).write(any(), any(), anyBoolean());
        delayed.changed(campaign, List.of(moved(1, false), npc(other)));
        for (int i = 0; i < DelayedWrites.ISOLATE_AFTER; i++) {
            delayed.writeNow(campaign);
        }
        doThrow(new DataAccessResourceFailureException("no connection")).when(writer)
                .write(any(), any(), anyBoolean());

        assertThat(delayed.writeNow(campaign)).isFalse();

        assertThat(written(DelayedWrites.ISOLATE_AFTER + 1).getLast()).hasSize(1);
        assertThat(delayed.unwritten()).isEqualTo(2);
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
        doNothing().when(writer).write(any(), any(), anyBoolean());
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

    /** What commits tried to write of what need not be written with them, each time. */
    @SuppressWarnings("unchecked")
    private List<List<Change>> triedInCommits(int times) {
        ArgumentCaptor<Collection<Change>> captor = ArgumentCaptor.forClass(Collection.class);
        verify(writer, times(times)).writeOrLeave(any(), captor.capture());
        return captor.getAllValues().stream().map(c -> (List<Change>) new ArrayList<>(c)).toList();
    }

    private void refuseInCommits(UUID id, RuntimeException why) {
        doAnswer(invocation -> {
            Collection<Change> changes = invocation.getArgument(1);
            if (changes.stream().anyMatch(c -> c.id().equals(id))) {
                throw why;
            }
            return null;
        }).when(writer).writeOrLeave(any(), any());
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

    private static void await(BooleanSupplier condition) {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        while (!condition.getAsBoolean()) {
            assertThat(System.nanoTime()).as("waited too long").isLessThan(until);
            Thread.onSpinWait();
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
}
