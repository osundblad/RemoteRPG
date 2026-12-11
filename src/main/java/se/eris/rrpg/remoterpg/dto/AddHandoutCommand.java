package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: makes a new handout, hidden from the players. The client makes the id, to open its editor at once. */
public record AddHandoutCommand(UUID id, String title) {
}
