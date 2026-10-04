package se.eris.rrpg.remoterpg.dto;

/**
 * The secret that lets a participant come back as themselves, with the session's join code so the client can build
 * a full rejoin link. A participant may ask for their own; the game master may ask for anyone's.
 */
public record RejoinKeyResponse(String rejoinKey, String joinCode) {
}
