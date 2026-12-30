package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Queue;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.LockSupport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** Who gets the next free place: whoever has had places for the shortest time, then whoever asked first. */
@Timeout(30)
class SharedPlacesTests {

    private static final UUID BUSY = UUID.randomUUID();
    private static final UUID RARE = UUID.randomUUID();

    /** Somebody who got a place. */
    private record Got(String name, SharedPlaces.Place place) {
    }

    private final ExecutorService callers = Executors.newVirtualThreadPerTaskExecutor();
    private final BlockingQueue<Got> got = new LinkedBlockingQueue<>();
    private final AtomicLong clock = new AtomicLong();
    private final SharedPlaces<UUID> places = new SharedPlaces<>(1, clock::get);

    @AfterEach
    void stop() {
        callers.shutdownNow();
    }

    /** Has somebody wait for a place, behind those who wait already. */
    private void waits(UUID who, String name) {
        waits(places, who, name);
    }

    private void waits(SharedPlaces<UUID> of, UUID who, String name) {
        int before = of.waiting();
        callers.submit(() -> got.add(new Got(name, of.take(who))));
        await().pollDelay(Duration.ZERO).pollInterval(Duration.ofMillis(2)).until(() -> of.waiting() == before + 1);
    }

    /** Gives the place back after so many milliseconds more, and tells who got it next. */
    private Got next(SharedPlaces.Place place, long millis) throws InterruptedException {
        pass(millis);
        places.giveBack(place);
        return next();
    }

    private void pass(long millis) {
        clock.addAndGet(Duration.ofMillis(millis).toNanos());
    }

    private Got next() throws InterruptedException {
        Got next = got.poll(10, TimeUnit.SECONDS);
        assertThat(next).isNotNull();
        return next;
    }

    @Test
    void whoSeldomWantsAPlaceIsNotBehindAllThatSomebodyElseAskedForBefore() throws Exception {
        SharedPlaces.Place first = places.take(BUSY);
        waits(BUSY, "second");
        waits(BUSY, "third");
        waits(RARE, "rare");

        Got next = next(first, 5);
        assertThat(next.name()).isEqualTo("rare");
        next = next(next.place(), 5);
        assertThat(next.name()).as("in the order they came").isEqualTo("second");
        next = next(next.place(), 5);
        assertThat(next.name()).isEqualTo("third");
        places.giveBack(next.place());
    }

    @Test
    void amongThoseWhoHadNothingTheFirstToAskIsFirst() throws Exception {
        SharedPlaces.Place first = places.take(BUSY);
        waits(UUID.randomUUID(), "one");
        waits(UUID.randomUUID(), "two");
        waits(UUID.randomUUID(), "three");

        List<String> order = new ArrayList<>();
        SharedPlaces.Place place = first;
        for (int i = 0; i < 3; i++) {
            Got next = next(place, 5);
            order.add(next.name());
            place = next.place();
        }
        places.giveBack(place);
        assertThat(order).containsExactly("one", "two", "three");
    }

    /** The busy one has a place still, and has had it for longer than somebody else had one they gave back. */
    @Test
    void aPlaceSomebodyHasNowCountsToo() throws Exception {
        SharedPlaces<UUID> two = new SharedPlaces<>(2, clock::get);
        SharedPlaces.Place kept = two.take(BUSY);
        SharedPlaces.Place other = two.take(RARE);
        pass(10);
        two.giveBack(other);
        SharedPlaces.Place third = two.take(UUID.randomUUID());
        pass(10);
        waits(two, BUSY, "busy");
        waits(two, RARE, "rare");

        two.giveBack(third);

        Got next = next();
        assertThat(next.name()).isEqualTo("rare");
        two.giveBack(kept);
        two.giveBack(next.place());
        two.giveBack(next().place());
    }

    /** Else who was away for an hour could have an hour of places before anybody else had one. */
    @Test
    void whoComesDoesNotGetBackTheTimeTheyLeftToOthers() throws Exception {
        SharedPlaces.Place first = places.take(BUSY);
        waits(BUSY, "busy 1");
        Got next = next(first, 3_600_000);
        waits(BUSY, "busy 2");
        waits(RARE, "rare 1");
        next = next(next.place(), 5);
        assertThat(next.name()).isEqualTo("rare 1");
        waits(RARE, "rare 2");

        next = next(next.place(), 10); // more than the busy one has had since the newcomer came

        assertThat(next.name()).isEqualTo("busy 2");
        next = next(next.place(), 5);
        places.giveBack(next.place());
    }

    /** One always has a place, asking for the next before giving it back, while another has all the rest. */
    @Test
    void whoAlwaysHasAPlaceSavesUpNoTime() throws Exception {
        SharedPlaces<UUID> four = new SharedPlaces<>(4, clock::get);
        SharedPlaces.Place kept = four.take(RARE);
        for (int i = 0; i < 6000; i++) { // ten minutes
            SharedPlaces.Place one = four.take(BUSY);
            SharedPlaces.Place other = four.take(BUSY);
            pass(100);
            SharedPlaces.Place next = four.take(RARE);
            four.giveBack(kept);
            kept = next;
            four.giveBack(one);
            four.giveBack(other);
        }
        Queue<SharedPlaces.Place> has = new ArrayDeque<>(List.of(kept, four.take(RARE), four.take(RARE),
                four.take(RARE)));
        waits(four, UUID.randomUUID(), "newcomer");

        int jobs = 0;
        Got next;
        do {
            waits(four, RARE, "again");
            pass(100);
            four.giveBack(has.remove());
            next = next();
            has.add(next.place());
            jobs++;
        } while (!next.name().equals("newcomer"));

        assertThat(jobs).as("jobs done before the newcomer's").isLessThanOrEqualTo(4);
        for (int i = 0; i < jobs - 1; i++) {
            four.giveBack(has.remove());
        }
        while (four.waiting() > 0 || !has.isEmpty() || !got.isEmpty()) {
            Got late = got.poll(20, TimeUnit.MILLISECONDS);
            if (late != null) {
                has.add(late.place());
            }
            if (!has.isEmpty()) {
                four.giveBack(has.remove());
            }
        }
    }

    /** Two others want a place whenever they have none, and one who had far more than them waits. */
    @Test
    void whoWaitsWhileOthersAskAllTheTimeGetsAPlace() throws Exception {
        List<UUID> others = List.of(UUID.randomUUID(), UUID.randomUUID());
        SharedPlaces.Place first = places.take(BUSY);
        waits(others.get(0), "0");
        waits(others.get(1), "1");
        waits(BUSY, "busy");
        Got next = next(first, 100);
        int before = 0;
        while (!next.name().equals("busy")) {
            before++;
            waits(others.get(Integer.parseInt(next.name())), next.name());
            next = next(next.place(), 5);
        }

        assertThat(before).as("a hundred milliseconds each, five at a time").isEqualTo(40);
        next = next(next.place(), 5);
        next = next(next.place(), 5);
        places.giveBack(next.place());
    }

    @Test
    void whoWaitsNoLongerIsNotGivenAPlace_andTheNextIs() throws Exception {
        SharedPlaces.Place first = places.take(BUSY);
        assertThat(places.takeWithin(RARE, Duration.ofMillis(20))).isNull();
        assertThat(places.waiting()).isZero();
        waits(BUSY, "busy");

        Got next = next(first, 5);
        assertThat(next.name()).isEqualTo("busy");
        places.giveBack(next.place());
        SharedPlaces.Place free = places.takeWithin(RARE, Duration.ZERO);
        assertThat(free).as("a free one needs no waiting").isNotNull();
        places.giveBack(free);
    }

    /** Somebody's roll does not wait for all of their sheets that asked before it. */
    @Test
    void ofOnesOwnAPlaceBoundedMoreGoesFirst() throws Exception {
        SharedPlaces<UUID> one = new SharedPlaces<>(1, new SharedPlaces.Bounds(1, 1, 1), clock::get);
        assertThat(orderOf(one, Duration.ZERO)).containsExactly("roll", "roll", "sheet", "sheet");
    }

    /** Or a sheet would get none while they go on rolling and there are places for one of theirs at a time. */
    @Test
    void ofOnesOwnAPlaceThatHasWaitedLongIsNotPassedBy() throws Exception {
        SharedPlaces<UUID> one = new SharedPlaces<>(1, new SharedPlaces.Bounds(1, 1, 1), clock::get);
        assertThat(orderOf(one, SharedPlaces.LONGEST_BEHIND)).containsExactly("sheet", "sheet", "roll", "roll");
    }

    /** The order in which two sheets and two rolls that asked after them get the only place, after {@code later}. */
    private List<String> orderOf(SharedPlaces<UUID> one, Duration later) throws InterruptedException {
        SharedPlaces.Place first = one.take(BUSY);
        List<String> got = new CopyOnWriteArrayList<>();
        List<Thread> all = new ArrayList<>();
        for (String what : List.of("sheet", "sheet", "roll", "roll")) {
            all.add(Thread.ofVirtual().start(() -> {
                SharedPlaces.Place place = one.takeWithin(BUSY, Duration.ofSeconds(20), what.equals("roll"));
                got.add(what);
                one.giveBack(place);
            }));
            int waiting = all.size();
            await().until(() -> one.waiting() == waiting);
        }

        clock.addAndGet(later.toNanos());
        one.giveBack(first);
        for (Thread thread : all) {
            thread.join();
        }
        return got;
    }

    /** Many who wait so briefly that places are often given as they give up, some of them interrupted then. */
    @Test
    void noPlaceIsLostWhenItIsGivenAsItsWaiterGivesUp() throws Exception {
        SharedPlaces<UUID> two = new SharedPlaces<>(2);
        AtomicInteger had = new AtomicInteger();
        AtomicInteger most = new AtomicInteger();
        AtomicInteger none = new AtomicInteger();
        List<Thread> all = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            UUID who = new UUID(0, i % 3);
            all.add(Thread.ofPlatform().start(() -> {
                for (int n = 0; n < 3000; n++) {
                    SharedPlaces.Place place = two.takeWithin(who, Duration.ofNanos(n % 40 * 1000L));
                    if (place == null) {
                        none.incrementAndGet();
                    } else {
                        most.accumulateAndGet(had.incrementAndGet(), Math::max);
                        LockSupport.parkNanos(10_000);
                        had.decrementAndGet();
                        two.giveBack(place);
                    }
                    Thread.interrupted();
                }
            }));
        }
        while (all.stream().anyMatch(Thread::isAlive)) {
            all.forEach(Thread::interrupt);
            Thread.sleep(1);
        }

        assertThat(none).as("gave up").hasPositiveValue();
        assertThat(most).as("at once").hasValue(2);
        assertThat(two.waiting()).isZero();
        assertThat(two.accounts()).isZero();
        SharedPlaces.Place one = two.takeWithin(BUSY, Duration.ZERO);
        SharedPlaces.Place other = two.takeWithin(BUSY, Duration.ZERO);
        assertThat(one).isNotNull();
        assertThat(other).isNotNull();
        assertThat(two.takeWithin(BUSY, Duration.ZERO)).as("no more than there were").isNull();
    }

    @Test
    void whoIsInterruptedGetsNone_andIsInterruptedStill() throws Exception {
        SharedPlaces.Place first = places.take(BUSY);
        AtomicBoolean interrupted = new AtomicBoolean();
        Thread waiting = Thread.ofVirtual().start(() -> {
            SharedPlaces.Place none = places.takeWithin(RARE, Duration.ofDays(1));
            interrupted.set(none == null && Thread.currentThread().isInterrupted());
        });
        await().until(() -> places.waiting() == 1);

        waiting.interrupt();
        waiting.join();

        assertThat(interrupted).isTrue();
        assertThat(places.waiting()).isZero();
        places.giveBack(first);

        Thread.currentThread().interrupt();
        assertThat(places.takeWithin(RARE, Duration.ofDays(1))).as("a free one, but interrupted before").isNull();
        assertThat(Thread.interrupted()).isTrue();
    }

    @Test
    void nobodyIsRememberedOnceNobodyWantsAPlace() {
        SharedPlaces.Place first = places.take(BUSY);
        assertThat(places.takeWithin(RARE, Duration.ofMillis(1))).isNull();
        assertThat(places.accounts()).as("who had nothing is forgotten at once").isEqualTo(1);

        places.giveBack(first);

        assertThat(places.accounts()).isZero();
    }

    /** Then a place is free although somebody waits: it is kept for the others. */
    @Test
    void whoHasAsManyAsOneMayWaits_andAnotherDoesNot() {
        SharedPlaces<UUID> four = new SharedPlaces<>(4, 2);
        SharedPlaces.Place first = four.take(BUSY);
        four.take(BUSY);

        assertThat(four.takeWithin(BUSY, Duration.ofMillis(20))).isNull();
        assertThat(four.takeWithin(RARE, Duration.ZERO)).isNotNull();

        four.giveBack(first);
        assertThat(four.takeWithin(BUSY, Duration.ZERO)).isNotNull();
    }
}
