package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: opens a handout on the screens of the players it is for, revealing it first if it is hidden. */
public record OpenHandoutCommand(UUID handoutId) {
}
