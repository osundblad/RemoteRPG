package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.UUID;
import java.util.function.LongSupplier;
import java.util.function.ToLongFunction;


/**
 * Whether a map has room for more: the limits of what one map holds, checked by everything that adds to it (the board
 * commands, the imports and putting back what was deleted) with the same messages. Adding nothing ({@code more} 0) is
 * never refused. It runs in the transaction of the command that asks. The limits are those in force ({@link Limits}),
 * but for what was on the map already: see {@link #forWhatWasThere}.
 */
@Component
public class MapRoom {

    /** The most PCs with a light that a map takes past its limits of lights: more than any party has. */
    static final int PARTY = 20;

    private final TokenRepository tokens;
    private final MapObjectRepository objects;
    private final WallRepository walls;
    private final NoteRepository notes;
    private final StrokeRepository strokes;
    private final MapFloorRepository floors;
    /** How many of a kind a map holds. */
    private final ToLongFunction<Limit> most;
    /** Whether a player asks, who is not told how much there is on the map: some of it may be hidden from them. */
    private final boolean player;

    @Autowired
    public MapRoom(TokenRepository tokens, MapObjectRepository objects, WallRepository walls, NoteRepository notes,
                   StrokeRepository strokes, MapFloorRepository floors, Limits limits) {
        this(tokens, objects, walls, notes, strokes, floors, limits::of, false);
    }

    private MapRoom(TokenRepository tokens, MapObjectRepository objects, WallRepository walls, NoteRepository notes,
                    StrokeRepository strokes, MapFloorRepository floors, ToLongFunction<Limit> most, boolean player) {
        this.player = player;
        this.most = most;
        this.tokens = tokens;
        this.objects = objects;
        this.walls = walls;
        this.notes = notes;
        this.strokes = strokes;
        this.floors = floors;
    }

    /**
     * The room for what was on the map before: what an Undo puts back, and the pieces of what a GM erases in part.
     * It is held to the most a limit can be set to, so that a limit lowered meanwhile loses nothing.
     */
    MapRoom forWhatWasThere() {
        return new MapRoom(tokens, objects, walls, notes, strokes, floors, Limit::max, player);
    }

    /** The room as it is told to the actor: a player is told that there is none left, not how much is there. */
    MapRoom askedBy(ParticipantPrincipal actor) {
        return actor.isGm() ? this : new MapRoom(tokens, objects, walls, notes, strokes, floors, most, true);
    }

    /** Refuses {@code more} tokens on the map past {@link Limit#TOKENS_PER_MAP}. */
    void requireTokenRoom(UUID mapId, long more) {
        requireRoomOnMap(Limit.TOKENS_PER_MAP, () -> tokens.countByMapId(mapId), more, null);
    }

    /**
     * Refuses {@code more} tokens of a player's own on the map past {@link Limit#TOKENS_PER_PLAYER}.
     */
    void requirePlayerTokenRoom(UUID mapId, UUID participantId, long more) {
        requireRoom(Limit.TOKENS_PER_PLAYER,
                () -> tokens.countByMapIdAndOwnerParticipantId(mapId, participantId), more, null);
    }

    /** Refuses {@code more} objects on the map past {@link Limit#OBJECTS_PER_MAP}. */
    void requireObjectRoom(UUID mapId, long more) {
        requireRoom(Limit.OBJECTS_PER_MAP, () -> objects.countByMapId(mapId), more, null);
    }

    /**
     * Refuses lights ({@code moreLights}) and areas of darkness ({@code moreDarkness}) on the map past the limits of
     * each, and of the two together ({@link Limit#LIGHTS_TIMES_DARKNESS}); negative for what goes away with it. Not asked
     * for a party that moves on (see {@link #partyLights}), nor for what was on the map before: the limits of tokens
     * and objects hold those to the most there can be.
     */
    void requireLightRoom(UUID mapId, int moreLights, int moreDarkness) {
        if (moreLights <= 0 && moreDarkness <= 0) {
            return;
        }
        long lit = lights(mapId);
        long dark = objects.countDarknessOnMap(mapId);
        requireRoomOnMap(Limit.LIGHTS_PER_MAP, () -> lit, moreLights, null);
        requireRoomOnMap(Limit.DARKNESS_PER_MAP, () -> dark, moreDarkness, null);
        long together = (lit + moreLights) * (dark + moreDarkness);
        if (together > lit * dark && together > most.applyAsLong(Limit.LIGHTS_TIMES_DARKNESS)) {
            throw Errors.overLimit(player ? "This map can have no more lights" : "This map has " + lit + (lit == 1 ? " light and " : " lights and ") + dark
                    + (dark == 1 ? " area" : " areas") + " of darkness. Remove some of either to add more");
        }
    }

    /**
     * How many of the {@code lit} PCs with a light that come to a map are let in whatever its limits of lights, so
     * that a party with its torches can always move on: as many as make {@value #PARTY} with the {@code present} ones.
     */
    static int partyLights(long present, long lit) {
        return (int) Math.clamp(PARTY - present, 0, lit);
    }

    /** How many lights an import can add to the map once these objects are gone from it. */
    long lightRoom(UUID mapId, List<MapObject> leaving) {
        long lit = lights(mapId) - leaving.stream().filter(o -> o.getLight() != null).count();
        long dark = objects.countDarknessOnMap(mapId) - leaving.stream().filter(MapObject::isDarkness).count();
        long total = most.applyAsLong(Limit.LIGHTS_PER_MAP);
        if (dark > 0) {
            total = Math.min(total, most.applyAsLong(Limit.LIGHTS_TIMES_DARKNESS) / dark);
        }
        return Math.max(0, total - lit);
    }

    private long lights(UUID mapId) {
        return tokens.countLightsOnMap(mapId) + objects.countLightsOnMap(mapId);
    }

    /**
     * Refuses {@code more} walls on the map past {@link Limit#WALLS_PER_MAP}. A wall that bends counts as the straight
     * lines it is made of ({@link Wall#lineCount}): those are what working out the view takes.
     */
    void requireWallRoom(UUID mapId, long more) {
        requireRoom(Limit.WALLS_PER_MAP, () -> walls.countLinesByMapId(mapId), more, null);
    }

    /**
     * As {@link #requireWallRoom(UUID, long)}, for erasing parts of walls, which leaves {@code more} walls where each
     * erased stretch splits one in two.
     */
    void requireWallRoomToErase(UUID mapId, long more) {
        if (noRoom(Limit.WALLS_PER_MAP, () -> walls.countLinesByMapId(mapId), more) != null) {
            throw Errors.badRequest("Erasing that would leave too many pieces; erase whole walls instead");
        }
    }

    /** Refuses {@code more} notes on the map past {@link Limit#NOTES_PER_MAP}. */
    void requireNoteRoom(UUID mapId, long more) {
        requireRoom(Limit.NOTES_PER_MAP, () -> notes.countByMapId(mapId), more, null);
    }

    /**
     * Refuses {@code more} drawings on the map past {@link Limit#DRAWINGS_PER_MAP}, and
     * {@code morePlayerDrawn} of them drawn by players past {@link Limit#PLAYER_DRAWINGS_PER_MAP}.
     */
    void requireStrokeRoom(UUID mapId, long more, long morePlayerDrawn) {
        requireRoomOnMap(Limit.DRAWINGS_PER_MAP, () -> strokes.countByMapId(mapId), more, "Clear the drawing first");
        requireRoom(Limit.PLAYER_DRAWINGS_PER_MAP, () -> strokes.countByMapIdAndPlayerDrawnTrue(mapId),
                morePlayerDrawn, "Clear them first");
    }

    /**
     * As {@link #requireStrokeRoom(UUID, long, long)}, for erasing parts of drawings, which leaves {@code more}
     * drawings where each erased stretch splits one in two.
     */
    void requireStrokeRoomToErase(UUID mapId, long more, long morePlayerDrawn) {
        if (noRoom(Limit.DRAWINGS_PER_MAP, () -> strokes.countByMapId(mapId), more) != null
                || noRoom(Limit.PLAYER_DRAWINGS_PER_MAP, () -> strokes.countByMapIdAndPlayerDrawnTrue(mapId),
                        morePlayerDrawn) != null) {
            throw Errors.badRequest("Erasing that would leave too many pieces; erase whole drawings instead");
        }
    }

    /** {@link #requireRoom} for what may be hidden from the players, whom the refusal tells no numbers. */
    private void requireRoomOnMap(Limit limit, LongSupplier present, long more, @Nullable String advice) {
        if (player && more > 0) {
            Limits.requireRoom(limit.noRoomForPlayer(present.getAsLong(), more, most.applyAsLong(limit)), advice);
        } else {
            requireRoom(limit, present, more, advice);
        }
    }

    private void requireRoom(Limit limit, LongSupplier present, long more, @Nullable String advice) {
        Limits.requireRoom(noRoom(limit, present, more), advice);
    }

    /** Why there is no room, or null; what is present is counted only when there is more to come. */
    private @Nullable String noRoom(Limit limit, LongSupplier present, long more) {
        return more <= 0 ? null : limit.noRoom(present.getAsLong(), more, most.applyAsLong(limit));
    }

    /**
     * Refuses floors {@code more} on the map, or {@code changed} as it now is, past the limits of a map's floors: their
     * number ({@link Limit#FLOORS_PER_MAP}) and their corners in all
     * ({@link FloorValues#MAX_CORNERS_PER_MAP}).
     */
    void requireFloorRoom(UUID mapId, List<MapFloor> more, @Nullable MapFloor changed) {
        List<MapFloor> present = floors.findByMapIdStacked(mapId);
        requireRoom(Limit.FLOORS_PER_MAP, present::size, more.size(), null);
        long corners = present.stream().filter(f -> changed == null || !f.getId().equals(changed.getId()))
                .mapToLong(f -> FloorValues.corners(f.getPoints())).sum()
                + more.stream().mapToLong(f -> FloorValues.corners(f.getPoints())).sum()
                + (changed == null ? 0 : FloorValues.corners(changed.getPoints()));
        if (corners > FloorValues.MAX_CORNERS_PER_MAP) {
            throw Errors.badRequest("The map's floors have too many corners");
        }
    }
}
