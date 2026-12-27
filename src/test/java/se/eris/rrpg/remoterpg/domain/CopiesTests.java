package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatNullPointerException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

class CopiesTests {

    private static final int MANY = 100_000;

    /** So many keys whose hashes are all the same. */
    private static <K, V> Map<K, V> sameHash(Function<Integer, K> key, V value) {
        Map<K, V> map = IntStream.range(0, MANY).boxed().collect(Collectors.toMap(key, _ -> value));
        assertThat(map).hasSize(MANY);
        assertThat(map.keySet().stream().map(Object::hashCode).distinct()).hasSize(1);
        return map;
    }

    /** "Aa" and "BB" have the same hash, and so has every row of so many of them. */
    private static String name(int i) {
        return IntStream.range(0, 17).mapToObj(bit -> (i >> bit & 1) == 0 ? "Aa" : "BB").collect(Collectors.joining());
    }

    /** The hash of an id is its halves put together, so the same number in both cancels out. */
    private static UUID id(int i) {
        return new UUID(i, i);
    }

    /** Whoever sends a time or a sheet chooses its keys; compared one by one, these would take tens of seconds. */
    @Test
    void keysWithTheSameHashDoNotSlowATimeOrASheetDown() {
        Map<String, Integer> rests = sameHash(CopiesTests::name, 60);
        Map<UUID, Long> waiting = sameHash(CopiesTests::id, 10L);
        Map<UUID, ResourceValue> resources = sameHash(CopiesTests::id, new ResourceValue(1, null));

        assertTimeoutPreemptively(Duration.ofSeconds(4), () -> {
            assertThat(new GameTime(true, 0L, true, 10, 10, rests, waiting).restMinutes()).hasSize(MANY);
            assertThat(new SheetData(null, null, null, null, resources).resources()).hasSize(MANY);
        });
    }

    @Test
    void aCopyDoesNotChange() {
        Map<String, Integer> map = new HashMap<>(Map.of("Short rest", 60));
        Map<String, Integer> copy = Copies.of(map);
        map.clear();
        assertThat(copy).containsExactly(Map.entry("Short rest", 60));
        assertThatThrownBy(copy::clear).isInstanceOf(UnsupportedOperationException.class);
        assertThat(Copies.<String, Integer>of(null)).isEmpty();
    }

    @Test
    void aMissingKeyOrValueIsRefused() {
        assertThatNullPointerException().isThrownBy(() -> Copies.of(Collections.singletonMap("Short rest", null)));
        assertThatNullPointerException().isThrownBy(() -> Copies.of(Collections.singletonMap((String) null, 1)));
    }
}
