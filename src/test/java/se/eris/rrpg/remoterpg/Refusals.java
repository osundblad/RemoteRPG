package se.eris.rrpg.remoterpg;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * How the tests check a refusal: the services and controllers refuse with a {@link ResponseStatusException}, and a
 * test says which status and why, so that a refusal for another reason (a 404 for an id that does not exist where a
 * 403 was meant, say) does not pass for the one it means.
 */
public final class Refusals {

    private Refusals() {
    }

    /**
     * Asserts that the call is refused with the status and a reason that contains the part: a stable and telling piece
     * of it, such as "Only the game master", rather than the whole message with its ids.
     */
    public static void refused(ThrowingCallable call, HttpStatus status, String reasonPart) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).as("the status of %s", e.getMessage()).isEqualTo(status);
            assertThat(e.getReason()).as("the reason").contains(reasonPart);
        });
    }
}
