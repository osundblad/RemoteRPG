package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Which pictures a player may put back on a token, and how long. */
class PicturesTakenOffTests {

    private static final Instant START = Instant.parse("2027-01-01T12:00:00Z");

    private final UUID token = UUID.randomUUID();
    private final UUID player = UUID.randomUUID();
    private final UUID image = UUID.randomUUID();
    private final Clock clock = mock(Clock.class);
    private final PicturesTakenOff takenOff = new PicturesTakenOff(clock);

    @BeforeEach
    void setUp() {
        when(clock.instant()).thenReturn(START);
    }

    @Test
    void oneIsKnownOfThatTokenAndPlayerOnly() {
        takenOff.add(token, player, image);

        assertThat(takenOff.contains(token, player, image)).isTrue();
        assertThat(takenOff.contains(token, player, UUID.randomUUID())).isFalse();
        assertThat(takenOff.contains(UUID.randomUUID(), player, image)).isFalse();
        assertThat(takenOff.contains(token, UUID.randomUUID(), image)).isFalse();
    }

    @Test
    void theLatestOfAPlayerAreKept_overAllTheirTokens() {
        takenOff.add(token, player, image);
        UUID second = UUID.randomUUID();
        takenOff.add(token, player, second);
        takenOff.add(token, player, image); // once more: now it is the latest
        for (int i = 1; i < PicturesTakenOff.MOST_OF_A_PLAYER; i++) {
            takenOff.add(UUID.randomUUID(), player, UUID.randomUUID());
        }

        assertThat(takenOff.contains(token, player, image)).isTrue();
        assertThat(takenOff.contains(token, player, second)).isFalse();
        assertThat(takenOff.size()).isEqualTo(PicturesTakenOff.MOST_OF_A_PLAYER);
    }

    @Test
    void thePlayersWhoTookOneOffLastAreKept() {
        takenOff.add(token, player, image);
        UUID second = UUID.randomUUID();
        takenOff.add(token, second, image);
        takenOff.add(token, player, UUID.randomUUID()); // now the player is the latest
        for (int i = 1; i < PicturesTakenOff.MOST_PLAYERS; i++) {
            takenOff.add(token, UUID.randomUUID(), image);
        }

        assertThat(takenOff.contains(token, player, image)).isTrue();
        assertThat(takenOff.contains(token, second, image)).isFalse();
    }

    @Test
    void noneOfATokenIsKnownOnceForgotten() {
        UUID other = UUID.randomUUID();
        takenOff.add(token, player, image);
        takenOff.add(token, other, image);
        takenOff.add(other, player, image);

        takenOff.forget(token);
        assertThat(takenOff.contains(token, player, image)).isFalse();
        assertThat(takenOff.contains(token, other, image)).isFalse();
        assertThat(takenOff.contains(other, player, image)).isTrue();
    }

    @Test
    void oneTakenOffLongAgoIsLetGoOf() {
        takenOff.add(token, player, image);

        when(clock.instant()).thenReturn(START.plus(PicturesTakenOff.KEEP));
        takenOff.sweep();
        assertThat(takenOff.contains(token, player, image)).as("just in time").isTrue();

        when(clock.instant()).thenReturn(START.plus(PicturesTakenOff.KEEP).plusMillis(1));
        takenOff.sweep();
        assertThat(takenOff.contains(token, player, image)).isFalse();
        assertThat(takenOff.size()).isZero();
    }
}
