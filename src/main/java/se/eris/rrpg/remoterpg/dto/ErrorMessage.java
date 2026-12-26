package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/**
 * Sent to {@code /user/queue/errors} when a STOMP command is rejected.
 *
 * @param rollRefused a roll was not made, which leaves the board as it was; after any other the board of whoever sent
 *                    it may differ from the server's
 * @param rollId      the id the client gave that roll, so that what waits for it can stop; null when it gave none
 */
public record ErrorMessage(int status, String message, boolean rollRefused, @Nullable UUID rollId) {

    public ErrorMessage(int status, String message) {
        this(status, message, false, null);
    }
}
