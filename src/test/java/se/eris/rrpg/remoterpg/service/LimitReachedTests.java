package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

/** Which refusals are told to be for one of the server's limits, so that the page asks for the limits again. */
class LimitReachedTests {

    private final Limits limits = TestLimits.asBuilt();

    @Test
    void aTextThatIsTooLongIsForALimit() {
        assertThat(LimitReachedException.in(catchThrowableOfType(ResponseStatusException.class,
                () -> limits.requireLength(Limit.TOKEN_NAME_LENGTH, "A name", "x".repeat(10_000), null)))).isTrue();
    }

    @Test
    void whatFindsNoRoomIsForALimit() {
        assertThat(LimitReachedException.in(catchThrowableOfType(ResponseStatusException.class,
                () -> limits.requireRoom(Limit.TOKENS_PER_MAP, 1_000_000, 1)))).isTrue();
    }

    @Test
    void aRollRefusedForALimitStaysSoWhenItIsNamed() {
        RollRefusedException roll = new RollRefusedException(
                new LimitReachedException(HttpStatus.BAD_REQUEST, "Dice must be at most 100 characters"));

        assertThat(LimitReachedException.in(roll.of(UUID.randomUUID()))).isTrue();
        assertThat(roll.getReason()).isEqualTo("Dice must be at most 100 characters");
    }

    @Test
    void othersAreNot() {
        assertThat(LimitReachedException.in(Errors.badRequest("Empty file"))).isFalse();
        assertThat(LimitReachedException.in(new RollRefusedException(HttpStatus.BAD_REQUEST, "No dice"))).isFalse();
    }
}
