package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;

import java.util.UUID;

/**
 * The caches of what is on a campaign's boards: its tokens, walls, objects, drawings and notes, each read once and
 * forgotten on its own when one of its kind changes (see {@link CampaignCache}). {@link BoardCacheListener} tells them
 * of what Hibernate writes; the database's own deletions are told here.
 */
@Service
public class BoardCaches {

    private final TokenCache tokens;
    private final WallCache walls;
    private final ObjectCache objects;
    private final StrokeCache strokes;
    private final NoteCache notes;

    public BoardCaches(TokenCache tokens, WallCache walls, ObjectCache objects, StrokeCache strokes, NoteCache notes) {
        this.tokens = tokens;
        this.walls = walls;
        this.objects = objects;
        this.strokes = strokes;
        this.notes = notes;
    }

    public TokenCache tokens() {
        return tokens;
    }

    public WallCache walls() {
        return walls;
    }

    public ObjectCache objects() {
        return objects;
    }

    public StrokeCache strokes() {
        return strokes;
    }

    public NoteCache notes() {
        return notes;
    }

    /** A map of the campaign was deleted: what was on it went by the database's cascade, unseen by the listener. */
    public void mapRemoved(UUID sessionId) {
        tokens.changed(sessionId);
        walls.changed(sessionId);
        objects.changed(sessionId);
        strokes.changed(sessionId);
        notes.changed(sessionId);
    }

    /** The campaign was deleted: what is kept of it goes once the deletion commits. */
    public void campaignDeleted(UUID sessionId) {
        tokens.deleted(sessionId);
        walls.deleted(sessionId);
        objects.deleted(sessionId);
        strokes.deleted(sessionId);
        notes.deleted(sessionId);
    }
}
