package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.util.List;
import java.util.UUID;
import java.util.function.ToLongFunction;


/**
 * Whether a map has room for more: the limits of what one map holds, checked by everything that adds to it (the board
 * commands, the imports and putting back what was deleted) with the same messages. Adding nothing ({@code more} 0) is
 * never refused. It runs in the transaction of the command that asks. The limits are those in force ({@link Limits}),
 * but for what was on the map already: see {@link #forWhatWasThere}.
 */
@Component
public class MapRoom {

    private final TokenRepository tokens;
    private final MapObjectRepository objects;
    private final WallRepository walls;
    private final NoteRepository notes;
    private final StrokeRepository strokes;
    private final MapFloorRepository floors;
    /** How many of a kind a map holds. */
    private final ToLongFunction<Limit> most;

    @Autowired
    public MapRoom(TokenRepository tokens, MapObjectRepository objects, WallRepository walls, NoteRepository notes,
                   StrokeRepository strokes, MapFloorRepository floors, Limits limits) {
        this(tokens, objects, walls, notes, strokes, floors, limits::of);
    }

    private MapRoom(TokenRepository tokens, MapObjectRepository objects, WallRepository walls, NoteRepository notes,
                    StrokeRepository strokes, MapFloorRepository floors, ToLongFunction<Limit> most) {
        this.most = most;
        this.tokens = tokens;
        this.objects = objects;
        this.walls = walls;
        this.notes = notes;
        this.strokes = strokes;
        this.floors = floors;
    }

    /**
     * The room for what was on the map before: what an Undo puts back, the pieces of what is erased in part, and
     * objects from a file. It is held to the most a limit can be set to, so that a limit lowered meanwhile loses
     * nothing.
     */
    MapRoom forWhatWasThere() {
        return new MapRoom(tokens, objects, walls, notes, strokes, floors, Limit::max);
    }

    /** Refuses {@code more} tokens on the map past {@link Limit#TOKENS_PER_MAP}. */
    void requireTokenRoom(UUID mapId, long more) {
        if (more > 0 && tokens.countByMapId(mapId) + more > most.applyAsLong(Limit.TOKENS_PER_MAP)) {
            throw Errors.badRequest("Too many tokens");
        }
    }

    /**
     * Refuses {@code more} tokens of a player's own on the map past {@link Limit#TOKENS_PER_PLAYER}.
     */
    void requirePlayerTokenRoom(UUID mapId, UUID participantId, long more) {
        long mostOfTheirs = most.applyAsLong(Limit.TOKENS_PER_PLAYER);
        if (more > 0 && tokens.countByMapIdAndOwnerParticipantId(mapId, participantId) + more > mostOfTheirs) {
            throw Errors.badRequest("You can have at most " + mostOfTheirs + " tokens");
        }
    }

    /** Refuses {@code more} objects on the map past {@link Limit#OBJECTS_PER_MAP}. */
    void requireObjectRoom(UUID mapId, long more) {
        if (more > 0 && objects.countByMapId(mapId) + more > most.applyAsLong(Limit.OBJECTS_PER_MAP)) {
            throw Errors.badRequest("Too many objects");
        }
    }

    /** Refuses {@code more} walls on the map past {@link Limit#WALLS_PER_MAP}. */
    void requireWallRoom(UUID mapId, long more) {
        requireWallRoom(mapId, more, "Too many walls");
    }

    /**
     * As {@link #requireWallRoom(UUID, long)}, for erasing parts of walls, which leaves {@code more} walls where each
     * erased stretch splits one in two.
     */
    void requireWallRoomToErase(UUID mapId, long more) {
        requireWallRoom(mapId, more, "Erasing that would leave too many pieces; erase whole walls instead");
    }

    private void requireWallRoom(UUID mapId, long more, String message) {
        if (more > 0 && walls.countByMapId(mapId) + more > most.applyAsLong(Limit.WALLS_PER_MAP)) {
            throw Errors.badRequest(message);
        }
    }

    /** Refuses {@code more} notes on the map past {@link Limit#NOTES_PER_MAP}. */
    void requireNoteRoom(UUID mapId, long more) {
        if (more > 0 && notes.countByMapId(mapId) + more > most.applyAsLong(Limit.NOTES_PER_MAP)) {
            throw Errors.badRequest("Too many notes");
        }
    }

    /**
     * Refuses {@code more} drawings on the map past {@link Limit#DRAWINGS_PER_MAP}, and
     * {@code morePlayerDrawn} of them drawn by players past {@link Limit#PLAYER_DRAWINGS_PER_MAP}.
     */
    void requireStrokeRoom(UUID mapId, long more, long morePlayerDrawn) {
        requireStrokeRoom(mapId, more, morePlayerDrawn, "Too many strokes; clear the drawing first",
                "Too many player drawings; clear them first");
    }

    /**
     * As {@link #requireStrokeRoom(UUID, long, long)}, for erasing parts of drawings, which leaves {@code more}
     * drawings where each erased stretch splits one in two.
     */
    void requireStrokeRoomToErase(UUID mapId, long more, long morePlayerDrawn) {
        String message = "Erasing that would leave too many pieces; erase whole drawings instead";
        requireStrokeRoom(mapId, more, morePlayerDrawn, message, message);
    }

    private void requireStrokeRoom(UUID mapId, long more, long morePlayerDrawn, String tooMany,
                                   String tooManyPlayerDrawn) {
        if (more > 0 && strokes.countByMapId(mapId) + more > most.applyAsLong(Limit.DRAWINGS_PER_MAP)) {
            throw Errors.badRequest(tooMany);
        }
        if (morePlayerDrawn > 0
                && strokes.countByMapIdAndPlayerDrawnTrue(mapId) + morePlayerDrawn
                > most.applyAsLong(Limit.PLAYER_DRAWINGS_PER_MAP)) {
            throw Errors.badRequest(tooManyPlayerDrawn);
        }
    }

    /**
     * Refuses floors {@code more} on the map, or {@code changed} as it now is, past the limits of a map's floors: their
     * number ({@link Limit#FLOORS_PER_MAP}) and their corners in all
     * ({@link FloorValues#MAX_CORNERS_PER_MAP}).
     */
    void requireFloorRoom(UUID mapId, List<MapFloor> more, @Nullable MapFloor changed) {
        List<MapFloor> present = floors.findByMapIdStacked(mapId);
        if (present.size() + more.size() > most.applyAsLong(Limit.FLOORS_PER_MAP) && !more.isEmpty()) {
            throw Errors.badRequest("Too many floors");
        }
        long corners = present.stream().filter(f -> changed == null || !f.getId().equals(changed.getId()))
                .mapToLong(f -> FloorValues.corners(f.getPoints())).sum()
                + more.stream().mapToLong(f -> FloorValues.corners(f.getPoints())).sum()
                + (changed == null ? 0 : FloorValues.corners(changed.getPoints()));
        if (corners > FloorValues.MAX_CORNERS_PER_MAP) {
            throw Errors.badRequest("The map's floors have too many corners");
        }
    }
}
