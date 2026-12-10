package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** Shows a hidden roll of the dice log, the roll {@code id}, to everybody (GM). */
public record RevealRollCommand(UUID id) {
}
