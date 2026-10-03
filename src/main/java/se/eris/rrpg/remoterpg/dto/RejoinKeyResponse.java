package se.eris.rrpg.remoterpg.dto;

/** The secret that lets one player come back as themselves; only the game master may ask for it. */
public record RejoinKeyResponse(String rejoinKey) {
}
