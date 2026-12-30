package se.eris.rrpg.remoterpg.service;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.test.util.ReflectionTestUtils;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.generator.engine.table.Table;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import tools.jackson.databind.json.JsonMapper;

import java.util.Map;
import java.util.Objects;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongConsumer;
import java.util.stream.IntStream;
import java.lang.ref.WeakReference;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** The forms kept read: which are, and for how long. */
class ParsedTablesTests {

    /**
     * A table where none is read. Not a mock: Mockito has every {@link TableJson} made after that, in every later test
     * class, ask whether it is one, which {@code GeneratorMemoryTests} would count.
     */
    private static final TableJson NO_TABLE = new TableJson("none", List.of(), List.of());

    /** How many places one may have for this. */
    private static final int EACH = 2;
    private final Processors places = new Processors(4, new SharedPlaces.Bounds(EACH, 4, EACH));
    private static final TableJson TABLE = new TableJson("a", List.of(), List.of());
    private final TableProjectChanges changes = new TableProjectChanges();
    private volatile Duration wait = Duration.ofSeconds(30);
    /** Tables of any size are read. */
    private static final LongConsumer ANY = _ -> {
    };
    private final ParsedTables parsed = new ParsedTables(_ -> List.of(), ANY,
            _ -> NO_TABLE, changes, () -> wait, places);
    private final UUID project = UUID.randomUUID();
    private final AtomicInteger reads = new AtomicInteger();

    /** How many times the form was read from the database, once it has been asked for now. */
    private int readsOf(String name, int length) {
        return readsOf(project, name, length);
    }

    private int readsOf(UUID projectId, String name, int length) {
        reads.set(0);
        parsed.form(projectId, name, () -> {
            reads.incrementAndGet();
            GeneratorForm form = mock(GeneratorForm.class);
            when(form.getContent()).thenReturn("x".repeat(length));
            return form;
        });
        return reads.get();
    }

    @Test
    void aFormIsReadOnceUntilItsProjectChanges() {
        assertThat(readsOf("rat.txt", 10)).isEqualTo(1);
        assertThat(readsOf("rat.txt", 10)).isZero();

        changes.changed(project);

        assertThat(readsOf("rat.txt", 10)).isEqualTo(1);
    }

    @Test
    void theFormsFilledInLastAreKept_byTheirNumber() {
        for (int i = 0; i < ParsedTables.KEPT_FORMS; i++) {
            readsOf("form " + i, 10);
        }
        assertThat(readsOf("form 0", 10)).isZero();

        readsOf("one more", 10);

        assertThat(readsOf("form 0", 10)).as("used lately").isZero();
        assertThat(readsOf("form 1", 10)).as("used longest ago").isEqualTo(1);
    }

    @Test
    void theFormsFilledInLastAreKept_byTheirLength() {
        int length = (int) ParsedTables.MAX_FORM_CHARS / 10;
        for (int i = 0; i < 10; i++) {
            readsOf("form " + i, length);
        }
        assertThat(readsOf("form 0", length)).isZero();

        assertThat(readsOf("one more", length)).isEqualTo(1);

        assertThat(readsOf("one more", length)).isZero();
        assertThat(readsOf("form 0", length)).isZero();
        assertThat(readsOf("too long", 11 * length)).isEqualTo(1);
        assertThat(readsOf("too long", 11 * length)).as("longer than all may be together").isEqualTo(1);
        assertThat(readsOf("rat.txt", 10)).isEqualTo(1);
        assertThat(readsOf("rat.txt", 10)).isZero();
    }

    @Test
    void aFormReadAgainCountsOnce() {
        UUID another = UUID.randomUUID();
        readsOf(another, "rat.txt", 10);
        for (int i = 0; i < 5; i++) {
            changes.changed(project);
            assertThat(readsOf("long", (int) ParsedTables.MAX_FORM_CHARS / 2)).isEqualTo(1);
        }

        assertThat(readsOf(another, "rat.txt", 10)).isZero();
    }

    private static List<Table> models(ParsedTables parsed, GeneratorProject project, String asker) {
        return parsed.models(project, asker, parsed.until());
    }

    private static GeneratorProject project(String owner) {
        GeneratorProject project = mock(GeneratorProject.class);
        when(project.getId()).thenReturn(UUID.randomUUID());
        when(project.getOwner()).thenReturn(owner);
        when(project.getUpdatedAt()).thenReturn(Instant.EPOCH);
        return project;
    }

    /** Reads a project's tables as slowly as the test likes, and counts how often. */
    private final CountDownLatch goOn = new CountDownLatch(1);
    private final AtomicInteger begun = new AtomicInteger();
    private final ParsedTables slow = new ParsedTables(_ -> {
        begun.incrementAndGet();
        try {
            goOn.await();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        return List.of();
    }, ANY, _ -> NO_TABLE, changes, () -> wait, places);

    private CompletableFuture<List<Table>> asked(GeneratorProject project) {
        return CompletableFuture.supplyAsync(() -> models(slow, project, project.getOwner()),
                Executors.newVirtualThreadPerTaskExecutor());
    }

    @Test
    void thoseWhoAskForAProjectWhileItIsReadShareTheReading() {
        GeneratorProject asked = project("anna");
        List<CompletableFuture<List<Table>>> all = new ArrayList<>(List.of(asked(asked)));
        await().until(() -> begun.get() == 1);
        for (int i = 0; i < 20; i++) {
            all.add(asked(asked));
        }

        goOn.countDown();

        assertThat(all).allSatisfy(one -> assertThat(one.join()).isEmpty());
        assertThat(begun).hasValue(1);
    }

    /**
     * A project too large to be kept is shared by those who roll on it at the same time, so that many at once do not
     * each have a copy in memory; a change of it is read for whoever asks next.
     */
    @Test
    void aProjectTooLargeToKeepIsSharedWhileItIsUsed() {
        AtomicInteger read = new AtomicInteger();
        TableJson table = JsonMapper.builder().build().readValue(
                "{\"name\": \"long\", \"entries\": [{\"result\": \"x\"}]}", TableJson.class);
        ParsedTables large = new ParsedTables(_ -> {
            read.incrementAndGet();
            return List.of(new GeneratorTableRepository.Stored("long", "x", null,
                    ParsedTables.MAX_PARSED + 1));
        }, ANY, _ -> table, changes, () -> wait, places);
        GeneratorProject asked = project("anna");

        List<Table> first = models(large, asked, "anna");
        assertThat(models(large, asked, "bo")).isSameAs(first);
        assertThat(large.kept(asked.getId())).isSameAs(first);
        assertThat(read).hasValue(1);

        changes.changed(asked.getId());
        assertThat(large.kept(asked.getId())).isNull();
        assertThat(models(large, asked, "bo")).isNotSameAs(first);
        assertThat(read).hasValue(2);
        assertThat(first).hasSize(1); // used until here
    }

    /** Those rolled on longest ago are let go of, though a small one stays beside the large; one in use is shared. */
    @Test
    void theTablesKeptAreBoundedTogether() {
        TableJson table = JsonMapper.builder().build().readValue(
                "{\"name\": \"long\", \"entries\": [{\"result\": \"x\"}]}", TableJson.class);
        ParsedTables some = new ParsedTables(_ -> List.of(new GeneratorTableRepository.Stored("long",
                "x", null, ParsedTables.MAX_PARSED)), ANY, _ -> table, changes, () -> wait, places);
        int most = (int) (ParsedTables.MAX_PARSED_IN_ALL / ParsedTables.MAX_PARSED);
        List<GeneratorProject> asked = IntStream.rangeClosed(0, most).mapToObj(_ -> project("anna")).toList();

        List<WeakReference<List<Table>>> read = asked.stream()
                .map(project -> new WeakReference<>(models(some, project, "anna"))).toList();

        await().until(() -> {
            System.gc();
            return read.getFirst().refersTo(null);
        });
        assertThat(some.kept(asked.getFirst().getId())).isNull();
        assertThat(asked.subList(1, most + 1)).allSatisfy(project ->
                assertThat(some.kept(project.getId())).isNotNull());
    }

    /** Whoever had the most read loses their own, in how much it is and in how many. */
    @Test
    void whoRollsOnManyProjectsPushesOutTheirOwn() {
        AtomicLong size = new AtomicLong(ParsedTables.MAX_PARSED);
        ParsedTables some = new ParsedTables(_ -> List.of(new GeneratorTableRepository.Stored("a", "x", null,
                size.get())), ANY, _ -> TABLE, changes, () -> wait, places);
        GeneratorProject annas = project("anna");
        models(some, annas, "anna");
        List<GeneratorProject> large = Stream.generate(() -> project("bo")).limit(6).toList();
        large.forEach(project -> models(some, project, "bo"));

        assertThat(keptFor(some, annas)).isTrue();
        assertThat(keptFor(some, large.getFirst())).isFalse();
        assertThat(keptFor(some, large.getLast())).isTrue();

        size.set(1);
        Stream.generate(() -> project("bo")).limit(ParsedTables.PARSED_PROJECTS + 5)
                .forEach(project -> models(some, project, "bo"));
        assertThat(keptFor(some, annas)).as("also when there are many small ones").isTrue();
    }

    /** Whether the project is kept, and not only there as somebody may use it still. */
    private static boolean keptFor(ParsedTables parsed, GeneratorProject project) {
        return ((Map<?, ?>) Objects.requireNonNull(ReflectionTestUtils.getField(parsed, "parsed")))
                .containsKey(project.getId());
    }

    /** One that took long, begun before a change, does not take the place of what was read after it. */
    @Test
    void anOlderReadingIsNotKeptOverANewerOne() {
        CountDownLatch older = new CountDownLatch(1);
        AtomicInteger read = new AtomicInteger();
        ParsedTables some = new ParsedTables(_ -> {
            if (read.incrementAndGet() == 1) {
                try {
                    older.await();
                } catch (InterruptedException e) {
                    throw new IllegalStateException(e);
                }
            }
            return List.of();
        }, ANY, _ -> TABLE, changes, () -> wait, places);
        GeneratorProject asked = project("anna");
        CompletableFuture<List<Table>> before = CompletableFuture.supplyAsync(() -> models(some, asked, "anna"),
                Executors.newVirtualThreadPerTaskExecutor());
        await().until(() -> read.get() == 1);
        changes.changed(asked.getId());
        List<Table> newer = models(some, asked, "bo");

        older.countDown();
        before.join();

        assertThat(some.kept(asked.getId())).isSameAs(newer);
        assertThat(read).hasValue(2);
    }

    /** A roll or a sheet has a place already, and reads its tables in it, whoever else waits for one. */
    @Test
    void whoHasAPlaceReadsInIt() {
        wait = Duration.ZERO;
        goOn.countDown();
        List<Processors.Held> held = new ArrayList<>();
        for (int i = 0; i < EACH; i++) {
            // Each on a thread of its own: one that has a place already takes no other
            held.add(CompletableFuture.supplyAsync(() -> places.forSheet("bo", Duration.ZERO),
                    Executors.newVirtualThreadPerTaskExecutor()).join());
        }
        assertThat(held).doesNotContainNull().allSatisfy(one -> assertThat(one.place()).isNotNull());
        assertTooMany(() -> models(slow, project("bo"), "bo"));

        Processors.Held mine = places.forRoll("anna", Duration.ZERO);
        try {
            assertThat(models(slow, project("bo"), "bo")).isEmpty();
        } finally {
            places.giveBack(mine);
        }
    }

    /** What a project read again, or grown too large to be kept, took before is not counted any more. */
    @Test
    void aProjectThatChangesOftenPushesNoOtherOut() {
        TableJson table = JsonMapper.builder().build().readValue(
                "{\"name\": \"long\", \"entries\": [{\"result\": \"x\"}]}", TableJson.class);
        AtomicInteger length = new AtomicInteger((int) ParsedTables.MAX_PARSED);
        ParsedTables some = new ParsedTables(_ -> List.of(new GeneratorTableRepository.Stored("long",
                "x", null, length.get())), ANY, _ -> table, changes, () -> wait, places);
        GeneratorProject still = project("anna");
        GeneratorProject changing = project("bo");
        models(some, still, "anna");

        for (int i = 0; i < 12; i++) {
            length.set((int) ParsedTables.MAX_PARSED + i % 2); // every second time too large to be kept
            changes.changed(changing.getId());
            models(some, changing, "bo");
        }

        assertThat(ReflectionTestUtils.getField(some, "parsedSize")).isEqualTo(ParsedTables.MAX_PARSED);
        assertThat(some.kept(still.getId())).isNotNull();
    }

    /** Its size was looked at before it was asked for, but it may have grown while who asks waited for a place. */
    @Test
    void aProjectThatIsTooLargeOnceItIsReadIsRefused_beforeAnythingIsMadeOfIt() {
        ParsedTables some = new ParsedTables(_ -> List.of(new GeneratorTableRepository.Stored("a", "x", null, 6),
                new GeneratorTableRepository.Stored("b", "x", null, 5)), size -> {
            if (size > 10) {
                throw new IllegalStateException("too large: " + size);
            }
        }, _ -> {
            throw new AssertionError("read");
        }, changes, () -> wait, places);

        assertThatThrownBy(() -> models(some, project("anna"), "anna")).hasMessage("too large: 11");
    }

    /** One that changed since is read again: what the others wait for is from before the change. */
    @Test
    void aProjectThatChangedWhileItIsReadIsReadAgain() {
        GeneratorProject asked = project("anna");
        CompletableFuture<List<Table>> before = asked(asked);
        await().until(() -> begun.get() == 1);
        changes.changed(asked.getId());

        // Another, as few processors leave each only one place
        CompletableFuture<List<Table>> after = CompletableFuture.supplyAsync(() -> models(slow, asked, "bo"),
                Executors.newVirtualThreadPerTaskExecutor());

        await().until(() -> begun.get() == 2);
        goOn.countDown();
        assertThat(before.join()).isEmpty();
        assertThat(after.join()).isEmpty();
    }

    /** Half the places each: one who has many large projects does not keep the others from theirs. */
    @Test
    void whoReadsAsManyAsOneMayWaitsAndIsRefused_andAnotherIsNot() {
        wait = Duration.ofMillis(50);
        List<CompletableFuture<List<Table>>> all = new ArrayList<>();
        for (int i = 0; i < EACH; i++) {
            all.add(asked(project("anna")));
        }
        await().until(() -> begun.get() == EACH);

        assertTooMany(() -> models(slow, project("anna"), "anna"));
        assertThat(begun).hasValue(EACH);
        all.add(asked(project("bo")));
        await().until(() -> begun.get() == EACH + 1);

        goOn.countDown();
        assertThat(all).allSatisfy(one -> assertThat(one.join()).isEmpty());
    }

    /** It counts for who asks: a public project's owner has as many places as before, whoever rolls on it. */
    @Test
    void readingSomebodyElsesProjectCountsForWhoAsks() {
        wait = Duration.ofMillis(50);
        List<CompletableFuture<List<Table>>> all = new ArrayList<>();
        for (int i = 0; i < EACH; i++) {
            GeneratorProject annas = project("anna");
            all.add(CompletableFuture.supplyAsync(() -> models(slow, annas, "bo"),
                    Executors.newVirtualThreadPerTaskExecutor()));
        }
        await().until(() -> begun.get() == EACH);

        assertTooMany(() -> models(slow, project("anna"), "bo"));
        all.add(asked(project("anna")));
        await().until(() -> begun.get() == EACH + 1);

        goOn.countDown();
        assertThat(all).allSatisfy(one -> assertThat(one.join()).isEmpty());
    }

    @Test
    void whoJoinsAReadingWaitsNoLongerThanForATurn() {
        GeneratorProject asked = project("anna");
        CompletableFuture<List<Table>> first = asked(asked);
        await().until(() -> begun.get() == 1);
        wait = Duration.ofMillis(50);

        assertTooMany(() -> models(slow, asked, "bo"));

        goOn.countDown();
        assertThat(first.join()).isEmpty();
    }

    private static void assertTooMany(ThrowingCallable ask) {
        assertThatThrownBy(ask).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void aProjectThatCannotBeReadIsReadAgainTheNextTime() {
        ParsedTables broken = new ParsedTables(_ -> {
            begun.incrementAndGet();
            throw new IllegalStateException("away");
        }, ANY, _ -> NO_TABLE, changes, () -> wait, places);
        GeneratorProject asked = project("anna");

        for (int i = 1; i <= 2; i++) {
            assertThatThrownBy(() -> models(broken, asked, "anna")).hasMessage("away");
            assertThat(begun).hasValue(i);
        }
    }

    /** One who has their share of the places waits for them alone: nobody waits, or is refused, together with them. */
    @Test
    void whoAsksForWhatSomebodyWaitsToReadReadsItThemselves() {
        List<CompletableFuture<List<Table>>> all = new ArrayList<>();
        for (int i = 0; i < EACH; i++) {
            all.add(asked(project("anna")));
        }
        await().until(() -> begun.get() == EACH);
        GeneratorProject wanted = project("anna");
        CompletableFuture<List<Table>> annas = asked(wanted);
        await().until(() -> places.waiting() == 1);

        all.add(CompletableFuture.supplyAsync(() -> models(slow, wanted, "bo"),
                Executors.newVirtualThreadPerTaskExecutor()));

        await().until(() -> begun.get() == EACH + 1);
        goOn.countDown();
        all.add(annas);
        assertThat(all).allSatisfy(one -> assertThat(one.join()).isEmpty());
    }
}
