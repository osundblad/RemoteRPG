package se.eris.rrpg.remoterpg.dto;

/**
 * Sent to {@code /user/queue/errors} when a STOMP command is rejected.
 *
 * @param rollRefused a roll was not made, which leaves the board as it was; after any other the board of whoever sent
 *                    it may differ from the server's
 */
public record ErrorMessage(int status, String message, boolean rollRefused) {

    public ErrorMessage(int status, String message) {
        this(status, message, false);
    }
}
