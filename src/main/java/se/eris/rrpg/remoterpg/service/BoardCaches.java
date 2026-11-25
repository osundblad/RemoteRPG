package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;

/**
 * The records of what is on a campaign's boards: its tokens, walls, objects, floors, drawings and notes, each worked out once
 * from a committed state of the campaign (see {@code PlayState}).
 */
@Service
public class BoardCaches {

    private final TokenCache tokens;
    private final WallCache walls;
    private final ObjectCache objects;
    private final StrokeCache strokes;
    private final NoteCache notes;
    private final FloorCache floors;

    public BoardCaches(TokenCache tokens, WallCache walls, ObjectCache objects, StrokeCache strokes, NoteCache notes,
                       FloorCache floors) {
        this.tokens = tokens;
        this.walls = walls;
        this.objects = objects;
        this.strokes = strokes;
        this.notes = notes;
        this.floors = floors;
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

    public FloorCache floors() {
        return floors;
    }
}
