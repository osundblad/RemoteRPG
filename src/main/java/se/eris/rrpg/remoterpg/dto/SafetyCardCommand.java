package se.eris.rrpg.remoterpg.dto;

/** Plays the safety card, asking the table for {@code kind}. */
public record SafetyCardCommand(SafetyCardKind kind) {
}
