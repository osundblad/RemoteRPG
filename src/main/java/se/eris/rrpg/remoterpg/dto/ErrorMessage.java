package se.eris.rrpg.remoterpg.dto;

/** Sent to {@code /user/queue/errors} when a STOMP command is rejected. */
public record ErrorMessage(int status, String message) {
}
