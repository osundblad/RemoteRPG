package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;

import java.util.List;
import java.util.UUID;

/**
 * Broadcast on the board topics. Only the fields relevant for the event type are set.
 * {@code mapId} tells which map an event concerns (null for campaign wide events). {@code settled} is false for
 * in-flight drag updates that have not been persisted yet.
 * {@code states} is the campaign's new list of PC/NPC states, {@code hitPoints} its new hit point settings,
 * {@code stats} its new list of stats (and {@code statModifierStyle} how modified stats are shown), {@code skills} its
 * new list of skills (and {@code trackExperience} whether PCs/NPCs collect experience in them). {@code sheet} is a
 * character's changed
 * sheet, which never goes on the players
 * topic: it is sent to the GM and, privately, to the player controlling the PC.
 * The GM topic gets every event; the players topic gets a filtered view (see PlayerFilter).
 */
public record BoardEvent(EventType type, UUID mapId, TokenDto token, UUID tokenId, boolean settled, StrokeDto stroke,
                          UUID strokeId, ParticipantDto participant, SessionSettings settings, WallDto wall,
                          UUID wallId, @JsonProperty("fogUpdate") FogUpdate FoWUpdate, MapDto map, GmView gmView,
                          NoteDto note, UUID noteId, PingDto ping, MapObjectDto object, UUID objectId,
                          List<CampaignStateDto> states, HitPointsDto hitPoints, List<CampaignStatDto> stats,
                          CharacterSheetDto sheet, List<CampaignSkillDto> skills, Boolean trackExperience,
                          StatModifierStyle statModifierStyle, List<GearDto> gear,
                          List<DerivedValue> derivedValues, UUID tablesProjectId) {

    /**
     * Every event but SKILLS_CHANGED, which alone carries {@code skills} and {@code trackExperience},
     * STATS_CHANGED, which alone carries {@code statModifierStyle}, {@code derivedValues} and {@code tablesProjectId}, and GEAR_CHANGED, which alone carries
     * {@code gear}.
     */
    public BoardEvent(EventType type, UUID mapId, TokenDto token, UUID tokenId, boolean settled, StrokeDto stroke,
                      UUID strokeId, ParticipantDto participant, SessionSettings settings, WallDto wall,
                      UUID wallId, FogUpdate fogUpdate, MapDto map, GmView gmView, NoteDto note, UUID noteId,
                      PingDto ping, MapObjectDto object, UUID objectId, List<CampaignStateDto> states,
                      HitPointsDto hitPoints, List<CampaignStatDto> stats, CharacterSheetDto sheet) {
        this(type, mapId, token, tokenId, settled, stroke, strokeId, participant, settings, wall, wallId, fogUpdate,
                map, gmView, note, noteId, ping, object, objectId, states, hitPoints, stats, sheet, null, null, null, null, null, null);
    }

    public static BoardEvent tokenAdded(UUID mapId, TokenDto token) {
        return new BoardEvent(EventType.TOKEN_ADDED, mapId, token, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent tokenMoved(UUID mapId, TokenDto token, boolean settled) {
        return new BoardEvent(EventType.TOKEN_MOVED, mapId, token, null, settled, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent tokenUpdated(UUID mapId, TokenDto token) {
        return new BoardEvent(EventType.TOKEN_UPDATED, mapId, token, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent tokenRemoved(UUID mapId, UUID tokenId) {
        return new BoardEvent(EventType.TOKEN_REMOVED, mapId, null, tokenId, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent strokeAdded(UUID mapId, StrokeDto stroke) {
        return new BoardEvent(EventType.STROKE_ADDED, mapId, null, null, true, stroke, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent strokeErased(UUID mapId, UUID strokeId) {
        return new BoardEvent(EventType.STROKE_ERASED, mapId, null, null, true, null, strokeId, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent strokesCleared(UUID mapId) {
        return new BoardEvent(EventType.STROKES_CLEARED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent playerStrokesCleared(UUID mapId) {
        return new BoardEvent(EventType.PLAYER_STROKES_CLEARED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent wallAdded(UUID mapId, WallDto wall) {
        return new BoardEvent(EventType.WALL_ADDED, mapId, null, null, true, null, null, null, null, wall, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent wallUpdated(UUID mapId, WallDto wall) {
        return new BoardEvent(EventType.WALL_UPDATED, mapId, null, null, true, null, null, null, null, wall, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent wallRemoved(UUID mapId, UUID wallId) {
        return new BoardEvent(EventType.WALL_REMOVED, mapId, null, null, true, null, null, null, null, null, wallId, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent noteAdded(UUID mapId, NoteDto note) {
        return new BoardEvent(EventType.NOTE_ADDED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, note, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent noteMoved(UUID mapId, NoteDto note, boolean settled) {
        return new BoardEvent(EventType.NOTE_MOVED, mapId, null, null, settled, null, null, null, null, null, null, null, null, null, note, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent noteUpdated(UUID mapId, NoteDto note) {
        return new BoardEvent(EventType.NOTE_UPDATED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, note, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent noteRemoved(UUID mapId, UUID noteId) {
        return new BoardEvent(EventType.NOTE_REMOVED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, noteId, null, null, null, null, null, null, null);
    }

    public static BoardEvent objectAdded(UUID mapId, MapObjectDto object) {
        return new BoardEvent(EventType.OBJECT_ADDED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, object, null, null, null, null, null);
    }

    public static BoardEvent objectMoved(UUID mapId, MapObjectDto object, boolean settled) {
        return new BoardEvent(EventType.OBJECT_MOVED, mapId, null, null, settled, null, null, null, null, null, null, null, null, null, null, null, null, object, null, null, null, null, null);
    }

    public static BoardEvent objectUpdated(UUID mapId, MapObjectDto object) {
        return new BoardEvent(EventType.OBJECT_UPDATED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, object, null, null, null, null, null);
    }

    public static BoardEvent objectRemoved(UUID mapId, UUID objectId) {
        return new BoardEvent(EventType.OBJECT_REMOVED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, objectId, null, null, null, null);
    }

    public static BoardEvent fogUpdated(UUID mapId, FogUpdate update) {
        return new BoardEvent(EventType.FOG_UPDATED, mapId, null, null, true, null, null, null, null, null, null, update, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent mapAdded(MapDto map) {
        return new BoardEvent(EventType.MAP_ADDED, map.id(), null, null, true, null, null, null, null, null, null, null, map, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent mapUpdated(MapDto map) {
        return new BoardEvent(EventType.MAP_UPDATED, map.id(), null, null, true, null, null, null, null, null, null, null, map, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent mapRemoved(UUID mapId) {
        return new BoardEvent(EventType.MAP_REMOVED, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent settingsChanged(SessionSettings settings) {
        return new BoardEvent(EventType.SETTINGS_CHANGED, null, null, null, true, null, null, null, settings, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    public static BoardEvent participantJoined(ParticipantDto participant) {
        return new BoardEvent(EventType.PARTICIPANT_JOINED, null, null, null, true, null, null, participant, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /** A participant's browser started (or resumed) pinging; carries the participant (its id is what matters). */
    public static BoardEvent participantConnected(ParticipantDto participant) {
        return new BoardEvent(EventType.PARTICIPANT_CONNECTED, null, null, null, true, null, null, participant, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /** A participant's browser has not pinged for a while (e.g. a backgrounded tab), but is not yet considered gone. */
    public static BoardEvent participantAway(ParticipantDto participant) {
        return new BoardEvent(EventType.PARTICIPANT_AWAY, null, null, null, true, null, null, participant, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /** A participant's browser stopped pinging long enough to be considered gone. */
    public static BoardEvent participantDisconnected(ParticipantDto participant) {
        return new BoardEvent(EventType.PARTICIPANT_DISCONNECTED, null, null, null, true, null, null, participant, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /** The game master removed a participant from the game for good. */
    public static BoardEvent participantRemoved(ParticipantDto participant) {
        return new BoardEvent(EventType.PARTICIPANT_REMOVED, null, null, null, true, null, null, participant, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /** Asks the game master to share where they are looking (sent only on the GM topic). */
    public static BoardEvent gmViewRequest() {
        return new BoardEvent(EventType.GM_VIEW_REQUEST, null, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /** The game master's current map and view, forwarded to the players who asked to follow. */
    public static BoardEvent gmView(GmView view) {
        return new BoardEvent(EventType.GM_VIEW, view.mapId(), null, null, true, null, null, null, null, null, null, null, null, view, null, null, null, null, null, null, null, null, null);
    }

    /** Somebody points at a spot on a map; shown briefly and never stored. */
    public static BoardEvent ping(UUID mapId, PingDto ping) {
        return new BoardEvent(EventType.PING, mapId, null, null, true, null, null, null, null, null, null, null, null, null, null, null, ping, null, null, null, null, null, null);
    }

    /** The campaign's hit point settings were saved. */
    public static BoardEvent hitPointsChanged(HitPointsDto hitPoints) {
        return new BoardEvent(EventType.HIT_POINTS_CHANGED, null, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, hitPoints, null, null);
    }

    /** The campaign's list of PC/NPC states was saved. */
    public static BoardEvent statesChanged(List<CampaignStateDto> states) {
        return new BoardEvent(EventType.STATES_CHANGED, null, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, states, null, null, null);
    }

    /** The campaign's list of stats, and how modified stats are shown, was saved. */
    public static BoardEvent statsChanged(List<CampaignStatDto> stats, StatModifierStyle statModifierStyle,
                                          List<DerivedValue> derivedValues, UUID tablesProjectId) {
        return new BoardEvent(EventType.STATS_CHANGED, null, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, stats, null, null, null, statModifierStyle, null, derivedValues, tablesProjectId);
    }

    /** The campaign's list of skills was saved. */
    public static BoardEvent skillsChanged(List<CampaignSkillDto> skills, boolean trackExperience) {
        return new BoardEvent(EventType.SKILLS_CHANGED, null, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, skills, trackExperience, null, null, null, null);
    }

    /** The campaign's library of gear was saved. */
    public static BoardEvent gearChanged(List<GearDto> gear) {
        return new BoardEvent(EventType.GEAR_CHANGED, null, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, gear, null, null);
    }

    /** A character's sheet was uploaded or its current HP changed. */
    public static BoardEvent sheetChanged(CharacterSheetDto sheet) {
        return new BoardEvent(EventType.SHEET_CHANGED, null, null, null, true, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, sheet);
    }
}
