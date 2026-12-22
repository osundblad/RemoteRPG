package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What a resource starts with: full, or empty when it counts up or has no maximum. */
class ResourceStartTests {

    @Test
    void itStartsFull_orEmptyWhenTheRestEmptiesIt_orWithoutAMaximum() {
        assertThat(resource(false).startOf(7)).isEqualTo(7);
        assertThat(resource(true).startOf(7)).isZero();
        assertThat(resource(false).startOf(null)).isZero();
    }

    private static Resource resource(boolean restEmpties) {
        return new Resource(UUID.randomUUID(), "Mana", null, null, false, false, null, restEmpties, false);
    }
}
