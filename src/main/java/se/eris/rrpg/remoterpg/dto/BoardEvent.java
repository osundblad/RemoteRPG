package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * Broadcast on the board topics. Only the fields relevant for the event type are set.
 * {@code settled} is false for in-flight drag updates that have not been persisted yet.
 * The GM topic gets every event; the players topic gets a filtered view (see PlayerFilter).
 */
public record BoardEvent(EventType type, TokenDto token, UUID tokenId, boolean settled, StrokeDto stroke,
                         UUID strokeId, UUID mapImageId, ParticipantDto participant, SessionSettings settings,
                         WallDto wall, UUID wallId, FogUpdate fogUpdate) {

    public static BoardEvent tokenAdded(TokenDto token) {
        return new BoardEvent(EventType.TOKEN_ADDED, token, null, true, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent tokenMoved(TokenDto token, boolean settled) {
        return new BoardEvent(EventType.TOKEN_MOVED, token, null, settled, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent tokenUpdated(TokenDto token) {
        return new BoardEvent(EventType.TOKEN_UPDATED, token, null, true, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent tokenRemoved(UUID tokenId) {
        return new BoardEvent(EventType.TOKEN_REMOVED, null, tokenId, true, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent strokeAdded(StrokeDto stroke) {
        return new BoardEvent(EventType.STROKE_ADDED, null, null, true, stroke, null, null, null, null, null, null, null);
    }

    public static BoardEvent strokeErased(UUID strokeId) {
        return new BoardEvent(EventType.STROKE_ERASED, null, null, true, null, strokeId, null, null, null, null, null, null);
    }

    public static BoardEvent strokesCleared() {
        return new BoardEvent(EventType.STROKES_CLEARED, null, null, true, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent playerStrokesCleared() {
        return new BoardEvent(EventType.PLAYER_STROKES_CLEARED, null, null, true, null, null, null, null, null, null,
                null, null);
    }

    public static BoardEvent mapChanged(UUID mapImageId) {
        return new BoardEvent(EventType.MAP_CHANGED, null, null, true, null, null, mapImageId, null, null, null, null, null);
    }

    public static BoardEvent settingsChanged(SessionSettings settings) {
        return new BoardEvent(EventType.SETTINGS_CHANGED, null, null, true, null, null, null, null, settings, null, null, null);
    }

    public static BoardEvent participantJoined(ParticipantDto participant) {
        return new BoardEvent(EventType.PARTICIPANT_JOINED, null, null, true, null, null, null, participant, null, null, null, null);
    }

    public static BoardEvent wallAdded(WallDto wall) {
        return new BoardEvent(EventType.WALL_ADDED, null, null, true, null, null, null, null, null, wall, null, null);
    }

    public static BoardEvent wallUpdated(WallDto wall) {
        return new BoardEvent(EventType.WALL_UPDATED, null, null, true, null, null, null, null, null, wall, null, null);
    }

    public static BoardEvent wallRemoved(UUID wallId) {
        return new BoardEvent(EventType.WALL_REMOVED, null, null, true, null, null, null, null, null, null, wallId, null);
    }

    public static BoardEvent fogUpdated(FogUpdate update) {
        return new BoardEvent(EventType.FOG_UPDATED, null, null, true, null, null, null, null, null, null, null, update);
    }
}
