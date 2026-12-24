package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.service.FightHistory.StateSnap;
import se.eris.rrpg.remoterpg.service.FightHistory.Step;
import se.eris.rrpg.remoterpg.service.FightHistory.TokenSnap;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** How many of a fight's turn changes are kept for Previous, and which go first. */
class FightHistoryTests {

    private final FightHistory history = new FightHistory();
    private final UUID map = new UUID(0, 1);

    /** A turn change from one fight to another, without tokens. */
    private static Step step(String before, String after) {
        return new Step(before, 1, Map.of(), after, 1, Map.of());
    }

    /** A fight as text of {@code length} characters, a text of its own each time. */
    private static String fight(int turn, int length) {
        return turn + "-".repeat(length - String.valueOf(turn).length());
    }

    /** Turn changes that each start where the last one ended. */
    private void turns(UUID mapId, int count, int length) {
        for (int i = 0; i < count; i++) {
            history.push(mapId, step(fight(i, length), fight(i + 1, length)));
        }
    }

    @Test
    void theLastFiftyTurnChangesAreKept_theLastFirst() {
        turns(map, 60, 100);

        assertThat(history.kept(map)).isEqualTo(FightHistory.MAX_STEPS);
        for (int turn = 60; turn > 10; turn--) {
            Step last = history.last(map).orElseThrow();
            assertThat(last.combatAfter()).isEqualTo(fight(turn, 100));
            assertThat(last.combatBefore()).isEqualTo(fight(turn - 1, 100));
            history.drop(map, last);
        }
        assertThat(history.last(map)).isEmpty();
        assertThat(history.bytes()).isZero();
    }

    @Test
    void onlyTheLastTurnChangeIsTaken() {
        turns(map, 2, 100);
        Step first = step(fight(0, 100), fight(1, 100));

        history.drop(map, first);
        history.drop(new UUID(0, 2), first);

        assertThat(history.kept(map)).isEqualTo(2);
    }

    @Test
    void whatATurnStartsFromIsKeptOnceWithWhatTheOneBeforeLeft() {
        UUID token = UUID.randomUUID();
        TokenSnap snap = new TokenSnap(List.of(new StateSnap(UUID.randomUUID(), 2, null)), true);
        Map<UUID, TokenSnap> tokens = Map.of(token, snap);
        history.push(map, new Step(fight(0, 1000), 1, tokens, fight(1, 1000), 1, tokens));
        long one = history.bytes();
        Step left = history.last(map).orElseThrow();

        history.push(map, new Step(fight(1, 1000), 1, new HashMap<>(tokens), fight(2, 1000), 2, Map.of()));

        Step last = history.last(map).orElseThrow();
        assertThat(last.combatBefore()).isSameAs(left.combatAfter());
        assertThat(last.tokensBefore()).isSameAs(left.tokensAfter());
        assertThat(last.roundAfter()).isEqualTo(2);
        assertThat(one).isEqualTo(4 * 1000 + 2 * 300);
        assertThat(history.bytes()).isEqualTo(6 * 1000 + 2 * 300);
    }

    @Test
    void aFightChangedBetweenTurnsKeepsWhatEachStartedFrom() {
        history.push(map, step("a", "b"));
        history.push(map, step("c", "d"));

        assertThat(history.last(map)).contains(step("c", "d"));
        assertThat(history.bytes()).isEqualTo(8);
    }

    @Test
    void aLargeFightKeepsFewerTurnChanges_butAlwaysTheLast() {
        turns(map, 20, 500_000);
        assertThat(history.kept(map)).isEqualTo(3);
        assertThat(history.bytes()).isLessThanOrEqualTo(FightHistory.MAX_BYTES);

        turns(map, 1, 3_000_000);
        assertThat(history.kept(map)).isEqualTo(1);
        assertThat(history.last(map).orElseThrow().combatAfter()).startsWith("1-");
    }

    @Test
    void theFightsUsedLongestAgoAreForgottenWhenAllTakeMuch() {
        UUID used = new UUID(1, 0);
        String large = "x".repeat(900_000); // one text for all of them: counted, not taken
        int fits = (int) (FightHistory.MAX_ALL_BYTES / 3_600_000);
        for (int i = 0; i < fits; i++) {
            history.push(new UUID(1, i), step(large, large));
        }
        assertThat(history.last(used)).isPresent();

        history.push(map, step(large, large));

        assertThat(history.kept(map)).isEqualTo(1);
        assertThat(history.kept(used)).isEqualTo(1);
        assertThat(history.kept(new UUID(1, 1))).isZero();
        assertThat(history.kept(new UUID(1, 2))).isEqualTo(1);
        assertThat(history.bytes()).isLessThanOrEqualTo(FightHistory.MAX_ALL_BYTES);
    }

    @Test
    void mapsThatAreGoneAreForgotten() {
        UUID other = new UUID(0, 2);
        UUID stays = new UUID(0, 3);
        List.of(map, other, stays).forEach(m -> turns(m, 2, 100));
        long all = history.bytes();

        history.forget(List.of(map, other, UUID.randomUUID()));

        assertThat(history.kept(map)).isZero();
        assertThat(history.last(other)).isEmpty();
        assertThat(history.kept(stays)).isEqualTo(2);
        assertThat(history.bytes()).isEqualTo(all / 3);
    }
}
