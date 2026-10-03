package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Broadcast to {@code /topic/session/{id}/board}. Only the fields relevant for the event type are set.
 * {@code settled} is false for in-flight drag updates that have not been persisted yet.
 */
public record BoardEvent(EventType type, TokenDto token, UUID tokenId, boolean settled, StrokeDto stroke,
                         UUID strokeId, UUID mapImageId, ParticipantDto participant, boolean playersMoveAnyPc) {

    public static BoardEvent tokenAdded(TokenDto token) {
        return new BoardEvent(EventType.TOKEN_ADDED, token, null, true, null, null, null, null, false);
    }

    public static BoardEvent tokenMoved(TokenDto token, boolean settled) {
        return new BoardEvent(EventType.TOKEN_MOVED, token, null, settled, null, null, null, null, false);
    }

    public static BoardEvent tokenUpdated(TokenDto token) {
        return new BoardEvent(EventType.TOKEN_UPDATED, token, null, true, null, null, null, null, false);
    }

    public static BoardEvent tokenRemoved(UUID tokenId) {
        return new BoardEvent(EventType.TOKEN_REMOVED, null, tokenId, true, null, null, null, null, false);
    }

    public static BoardEvent strokeAdded(StrokeDto stroke) {
        return new BoardEvent(EventType.STROKE_ADDED, null, null, true, stroke, null, null, null, false);
    }

    public static BoardEvent strokeErased(UUID strokeId) {
        return new BoardEvent(EventType.STROKE_ERASED, null, null, true, null, strokeId, null, null, false);
    }

    public static BoardEvent strokesCleared() {
        return new BoardEvent(EventType.STROKES_CLEARED, null, null, true, null, null, null, null, false);
    }

    public static BoardEvent mapChanged(UUID mapImageId) {
        return new BoardEvent(EventType.MAP_CHANGED, null, null, true, null, null, mapImageId, null, false);
    }

    public static BoardEvent settingsChanged(boolean playersMoveAnyPc) {
        return new BoardEvent(EventType.SETTINGS_CHANGED, null, null, true, null, null, null, null, playersMoveAnyPc);
    }

    public static BoardEvent participantJoined(ParticipantDto participant) {
        return new BoardEvent(EventType.PARTICIPANT_JOINED, null, null, true, null, null, null, participant, false);
    }
}
