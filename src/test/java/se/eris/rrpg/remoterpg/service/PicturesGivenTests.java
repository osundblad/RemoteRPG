package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Which pictures a player gets again, and how long. */
class PicturesGivenTests {

    private static final Instant START = Instant.parse("2027-01-01T12:00:00Z");

    private final UUID player = UUID.randomUUID();
    private final UUID image = UUID.randomUUID();
    private final Clock clock = mock(Clock.class);
    private final PicturesGiven given = new PicturesGiven(clock);

    @BeforeEach
    void setUp() {
        when(clock.instant()).thenReturn(START);
    }

    @Test
    void theLatestOfAPlayerAreTheirsAlone() {
        UUID second = UUID.randomUUID();
        given.add(player, image);
        given.add(player, second);
        given.add(player, image); // once more: now it is the latest
        for (int i = 1; i < PicturesGiven.MOST_OF_A_PLAYER; i++) {
            given.add(player, UUID.randomUUID());
        }

        assertThat(given.to(player)).hasSize(PicturesGiven.MOST_OF_A_PLAYER).contains(image).doesNotContain(second);
        assertThat(given.to(UUID.randomUUID())).isEmpty();
    }

    @Test
    void thePlayersWhoBroughtOneLastAreKept() {
        UUID second = UUID.randomUUID();
        given.add(player, image);
        given.add(second, image);
        given.add(player, image); // now the player is the latest
        for (int i = 1; i < PicturesGiven.MOST_PLAYERS; i++) {
            given.add(UUID.randomUUID(), image);
        }

        assertThat(given.to(player)).containsExactly(image);
        assertThat(given.to(second)).isEmpty();
    }

    @Test
    void oneGivenLongAgoIsLetGoOf() {
        given.add(player, image);

        when(clock.instant()).thenReturn(START.plus(PicturesGiven.KEEP));
        given.sweep();
        assertThat(given.to(player)).as("just in time").containsExactly(image);

        when(clock.instant()).thenReturn(START.plus(PicturesGiven.KEEP).plusMillis(1));
        given.sweep();
        assertThat(given.to(player)).isEmpty();
    }
}
