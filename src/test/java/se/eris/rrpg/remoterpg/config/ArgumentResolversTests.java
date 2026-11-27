package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The resolvers of a type go first; the others keep their order after them. */
class ArgumentResolversTests {

    @Test
    void theResolversOfTheTypeGoFirst_theOthersKeepTheirOrder() {
        List<Object> resolvers = List.of("spring's first", 1, "spring's second", 2L, 3);

        assertThat(ArgumentResolvers.first(resolvers, Integer.class))
                .containsExactly(1, 3, "spring's first", "spring's second", 2L);
    }

    @Test
    void withoutAResolverOfTheTypeNothingMoves() {
        assertThat(ArgumentResolvers.first(List.of("a", "b"), Integer.class)).containsExactly("a", "b");
    }
}
