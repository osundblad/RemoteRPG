package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.context.ApplicationEventPublisher;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.dto.CombatDto;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What the players have of each map's fight: sent when it is another, and which entries came or left. */
class PlayersFightsTests {

    private final CombatTracker combats = mock(CombatTracker.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final PlayersFights fights = new PlayersFights(combats, events);
    private final UUID campaign = new UUID(0, 9);
    private final UUID map = new UUID(0, 1);
    private final List<CombatDto> sent = new ArrayList<>();

    private static CombatDto fight(UUID... entries) {
        return new CombatDto(Combat.Stage.RUNNING, null, List.of(entries).stream()
                .map(id -> new CombatDto.Entry(id, List.of(), "Trap", 1, false, null, null, false, false, false, false,
                        false, false, false, null, List.of())).toList(), null, false);
    }

    @Test
    void whatCameAndWhatLeftIsTold_onlyWhenItIsSent() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        UUID c = UUID.randomUUID();

        assertThat(fights.send(map, fight(a, b), false, sent::add)).containsExactlyInAnyOrder(a, b);
        assertThat(fights.send(map, fight(a, b), false, sent::add)).isEmpty();
        when(combats.playersFight(map)).thenReturn(Optional.of(fight(b, c)));
        assertThat(fights.sendIfChanged(map, sent::add)).containsExactlyInAnyOrder(a, c);
        assertThat(fights.sendIfChanged(map, sent::add)).isEmpty();
        assertThat(sent).containsExactly(fight(a, b), fight(b, c));
    }

    @Test
    void aFightThatStartsIsSent_alsoWhenSomebodyLoadedItJustBefore() {
        CombatDto fight = fight(UUID.randomUUID());
        when(combats.playersFight(map)).thenReturn(Optional.of(fight));
        fights.loaded(campaign, map, fight);

        fights.send(map, fight, true, sent::add);

        assertThat(sent).containsExactly(fight);
    }

    @Test
    void whatIsLoadedStandsWhenItIsTheFightNow_andAMapWithoutAFightKeepsNothing() {
        CombatDto first = fight(UUID.randomUUID());
        when(combats.playersFight(map)).thenReturn(Optional.of(first));

        fights.loaded(campaign, map, first);
        assertThat(fights.send(map, first, false, sent::add)).isEmpty();
        assertThat(sent).isEmpty();
        fights.forget(List.of(map));
        fights.loaded(campaign, map, fight(UUID.randomUUID())); // not the fight any more
        fights.send(map, first, false, sent::add);
        assertThat(sent).containsExactly(first);

        when(combats.playersFight(map)).thenReturn(Optional.empty());
        assertThat(fights.sendIfChanged(map, sent::add)).isEmpty();
        fights.sendIfChanged(UUID.randomUUID(), sent::add);
        fights.loaded(campaign, map, first); // read before the fight ended, or the map was deleted
        assertThat(fights.kept()).isZero();
        assertThat(sent).hasSize(1);
    }

    /** One loads the board before a change, the other after it, and neither has got the change yet. */
    @Test
    void whenPlayersLoadedDifferentFightsTheNextChangeIsSent() {
        CombatDto old = fight(UUID.randomUUID());
        CombatDto now = fight(UUID.randomUUID());
        when(combats.playersFight(map)).thenReturn(Optional.of(now));

        for (List<CombatDto> loads : List.of(List.of(now, old), List.of(old, now), List.of(old, now, old, now))) {
            loads.forEach(fight -> fights.loaded(campaign, map, fight));
            fights.send(map, now, false, sent::add);
            fights.forget(List.of(map));
        }

        assertThat(sent).containsExactly(now, now, now);
    }

    /**
     * After a restart one player loads the board before a change is committed, and another after it, before it is sent:
     * that change is sent as no change, and the first is noted last. The players are sent the fight now, once.
     */
    @Test
    void aLoadOvertakenByAChangeAlreadySentHasTheFightNowSent() {
        CombatDto old = fight(UUID.randomUUID());
        CombatDto now = fight(UUID.randomUUID());
        when(combats.playersFight(map)).thenReturn(Optional.of(now));
        doAnswer(_ -> fights.sendIfChanged(map, sent::add)).when(events)
                .publishEvent(new PlayersFightBehind(campaign, map));

        fights.loaded(campaign, map, now);
        fights.sendIfChanged(map, sent::add);
        assertThat(sent).isEmpty();
        fights.loaded(campaign, map, old);

        assertThat(sent).containsExactly(now);
    }

    @Test
    void aLoadOfTheFightNowAsksForNothing() {
        CombatDto now = fight(UUID.randomUUID());
        when(combats.playersFight(map)).thenReturn(Optional.of(now));

        fights.loaded(campaign, map, now);
        when(combats.playersFight(map)).thenReturn(Optional.empty());
        fights.loaded(campaign, map, now);

        verify(events, never()).publishEvent(new PlayersFightBehind(campaign, map));
    }

    @Test
    void whatAllWereSentStandsWhateverIsLoaded() {
        CombatDto old = fight(UUID.randomUUID());
        CombatDto now = fight(UUID.randomUUID());
        when(combats.playersFight(map)).thenReturn(Optional.of(now));
        fights.send(map, old, false, sent::add);

        fights.loaded(campaign, map, now);
        fights.loaded(campaign, map, now);
        fights.send(map, now, false, sent::add);
        fights.loaded(campaign, map, old); // read before the change, noted after it was sent
        fights.sendIfChanged(map, sent::add);

        assertThat(sent).containsExactly(old, now);
    }

    /** The two maps' ids fall in the same place of a hash map. */
    @Test
    @Timeout(20)
    void oneMapWaitingForTheDatabaseHoldsUpNoOther() throws Exception {
        UUID other = new UUID(0, 17);
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch read = new CountDownLatch(1);
        when(combats.playersFight(map)).thenAnswer(_ -> {
            reading.countDown();
            read.await();
            return Optional.of(fight(UUID.randomUUID()));
        });
        CompletableFuture<Void> slow = CompletableFuture.runAsync(() -> fights.sendIfChanged(map, _ -> {
        }));
        reading.await();

        CompletableFuture.runAsync(() -> fights.send(other, fight(UUID.randomUUID()), false, sent::add))
                .orTimeout(10, TimeUnit.SECONDS).join();

        assertThat(sent).hasSize(1);
        assertThat(slow).isNotDone();
        read.countDown();
        slow.get();
        assertThat(fights.kept()).isEqualTo(2);
    }

    /** Or an update that shows them nothing new would tell them that something they do not see had changed. */
    @Test
    void whenAllFightsTakeTooMuch_whetherThePlayersHaveOneIsStillKnown() {
        PlayersFights few = new PlayersFights(combats, events, 1_500); // a fight of two entries takes about 600
        UUID second = UUID.randomUUID();
        UUID third = UUID.randomUUID();
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        few.send(map, fight(a, b), false, sent::add);
        few.send(second, fight(a, b), false, sent::add);
        few.send(third, fight(a, b), false, sent::add);
        assertThat(few.bytes()).as("the first is let go of").isEqualTo(1_232);
        when(combats.playersFight(map)).thenReturn(Optional.of(fight(a, b)));
        few.loaded(campaign, map, fight(a)); // read before the change they were sent
        sent.clear();

        assertThat(few.send(map, fight(a, b), false, sent::add)).isEmpty();
        assertThat(sent).isEmpty();
        assertThat(few.bytes()).as("kept whole again, and the second let go of").isEqualTo(1_232);

        assertThat(few.send(second, fight(b), false, sent::add)).as("what they had is not known").containsExactly(b);
        assertThat(sent).containsExactly(fight(b));
        few.send(third, fight(a, b), true, sent::add);
        assertThat(sent).as("one that starts is sent always").hasSize(2);

        few.forget(List.of(map, second, third));
        assertThat(few.kept()).isZero();
        assertThat(few.bytes()).isZero();
    }

    /** Each lets go of the other's, all the time. */
    @Test
    void twoThatLetGoOfEachOthersDoNotWaitForOneAnother() {
        PlayersFights one = new PlayersFights(combats, events, 700);
        UUID second = UUID.randomUUID();
        CompletableFuture.allOf(Stream.of(map, second).map(id -> CompletableFuture.runAsync(() -> {
            for (int i = 0; i < 20_000; i++) {
                one.send(id, fight(new UUID(1, i), new UUID(2, i)), false, _ -> {
                });
            }
        })).toArray(CompletableFuture[]::new)).orTimeout(10, TimeUnit.SECONDS).join();

        assertThat(one.kept()).isEqualTo(2);
    }

    /** The other one may be reading its campaign from the database, or sending to many. */
    @Test
    void oneThatLetsGoOfAnothersInUseDoesNotWaitForIt() {
        PlayersFights one = new PlayersFights(combats, events, 700);
        UUID second = UUID.randomUUID();
        one.send(map, fight(UUID.randomUUID(), UUID.randomUUID()), false, _ -> {
        });
        CombatDto next = fight(UUID.randomUUID(), UUID.randomUUID());

        one.send(map, next, false, _ -> CompletableFuture.runAsync(() ->
                one.send(second, fight(UUID.randomUUID(), UUID.randomUUID()), false, _ -> {
                })).orTimeout(10, TimeUnit.SECONDS).join());

        assertThat(one.send(map, next, false, _ -> {
        })).as("what they have is known").isEmpty();
        assertThat(one.kept()).isEqualTo(2);
        assertThat(one.bytes()).isLessThanOrEqualTo(700);
    }
}
