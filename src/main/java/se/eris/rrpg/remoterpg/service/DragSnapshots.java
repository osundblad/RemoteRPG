package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.LongSupplier;

import static se.eris.rrpg.remoterpg.service.BoardValidation.requireCoordinate;
import static se.eris.rrpg.remoterpg.service.BoardValidation.requireRotation;
import static se.eris.rrpg.remoterpg.service.BoardValidation.rotation;
import static se.eris.rrpg.remoterpg.service.BoardValidation.waypoints;

/**
 * The positions a drag sends while it is under way are only relayed, never stored. The first one is checked by the
 * move command as any move is, which reads the map and the token, object or note; the command then leaves here what it
 * relayed ({@link #remember}). The positions that follow are relayed from that, without the database: no transaction,
 * no connection, nothing read. Where the drag ends goes to the command again, which stores it.
 * <p>
 * What is left here is forgotten as soon as anything about the item, its map or the campaign's rules is sent out
 * ({@link #seen}), and a drag that stops for {@value #FORGET_AFTER_MS} ms is forgotten too: its next position is
 * checked again. Kept in memory only, like the drags themselves.
 */
@Component
public class DragSnapshots {

    /** How long a drag may pause before its next position is checked against the database again. */
    static final long FORGET_AFTER_MS = 3_000;

    private record Key(UUID participantId, UUID itemId) {
    }

    /** What a drag relays: the item as its first position found it, on which map of which campaign. */
    private record Snapshot(UUID sessionId, UUID mapId, Object item, long usedAt) {
    }

    private final ConcurrentMap<Key, Snapshot> snapshots = new ConcurrentHashMap<>();
    private final FogService fog;
    private final LongSupplier clock;

    @Autowired
    public DragSnapshots(FogService fog) {
        this(fog, System::currentTimeMillis);
    }

    DragSnapshots(FogService fog, LongSupplier clock) {
        this.fog = fog;
        this.clock = clock;
    }

    /** The token's position under way, relayed from what its drag found; null when the command must check it. */
    public @Nullable BoardEvent relayToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                           MoveTokenCommand cmd) {
        if (cmd.done() || cmd.tokenId() == null) {
            return null;
        }
        TokenDto token = find(actor, sessionId, mapId, cmd.tokenId(), TokenDto.class);
        if (token == null) {
            return null;
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        requireRotation(cmd.rotation());
        List<BoardPoint> waypoints = waypoints(cmd.waypoints());
        double turned = cmd.rotation() == null ? token.rotation() : rotation(cmd.rotation());
        // As the move command has it: only a player's way is shown to the others.
        return BoardEvent.tokenMoved(mapId, token.placed(cmd.x(), cmd.y(), turned), false,
                actor.isGm() ? null : waypoints);
    }

    /**
     * The object's position under way, relayed from what its drag found; null when the command must check it. A
     * player's drag is still checked against what the players see, from memory.
     */
    public @Nullable BoardEvent relayObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                            MoveObjectCommand cmd) {
        if (cmd.done() || cmd.objectId() == null) {
            return null;
        }
        MapObjectDto object = find(actor, sessionId, mapId, cmd.objectId(), MapObjectDto.class);
        if (object == null || !actor.isGm() && !fog.context(mapId).objectVisible(object)) {
            return null;
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        requireRotation(cmd.rotation());
        return BoardEvent.objectMoved(mapId, object.placed(cmd.x(), cmd.y(), rotation(cmd.rotation())), false);
    }

    /** The note's position under way, relayed from what its drag found; null when the command must check it. */
    public @Nullable BoardEvent relayNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveNoteCommand cmd) {
        if (cmd.done() || cmd.noteId() == null) {
            return null;
        }
        NoteDto note = find(actor, sessionId, mapId, cmd.noteId(), NoteDto.class);
        if (note == null) {
            return null;
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        return BoardEvent.noteMoved(mapId, note.placed(cmd.x(), cmd.y()), false);
    }

    /**
     * What the move command relayed for a position under way, which it checked: the token, object or note (its
     * {@code TokenDto}, {@code MapObjectDto} or {@code NoteDto}) the drag's next positions are relayed from.
     */
    public void remember(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID itemId, Object item) {
        snapshots.put(new Key(actor.participantId(), itemId),
                new Snapshot(sessionId, mapId, item, clock.getAsLong()));
    }

    /** The drag of the item ended: its next drag is checked again from the start. */
    public void forget(ParticipantPrincipal actor, UUID itemId) {
        snapshots.remove(new Key(actor.participantId(), itemId));
    }

    /**
     * Forgets what a sent event may have made out of date: the item it is about (anything but a position under way),
     * every drag on a changed or removed map, every drag in a campaign whose rules or participants changed.
     */
    public void seen(UUID sessionId, BoardEvent event) {
        if (snapshots.isEmpty()) {
            return;
        }
        switch (event.type()) {
            case TOKEN_MOVED, OBJECT_MOVED, NOTE_MOVED -> {
                if (event.settled()) {
                    forgetItem(itemOf(event));
                }
            }
            case TOKEN_ADDED, TOKEN_UPDATED, TOKEN_REMOVED, OBJECT_ADDED, OBJECT_UPDATED, OBJECT_REMOVED, NOTE_ADDED,
                 NOTE_UPDATED, NOTE_REMOVED -> forgetItem(itemOf(event));
            // Both always say which map (see their BoardEvent factories).
            case MAP_UPDATED, MAP_REMOVED -> snapshots.values().removeIf(s -> s.mapId().equals(event.mapId()));
            case SETTINGS_CHANGED, PARTICIPANT_REMOVED, PARTICIPANT_UPDATED ->
                    snapshots.values().removeIf(s -> s.sessionId().equals(sessionId));
            default -> {
                // Nothing a drag relays depends on it.
            }
        }
    }

    /** Forgets drags that stopped without a final position (e.g. a closed tab) or paused. */
    @Scheduled(fixedRate = FORGET_AFTER_MS)
    public void sweep() {
        long now = clock.getAsLong();
        snapshots.values().removeIf(s -> now - s.usedAt() > FORGET_AFTER_MS);
    }

    int remembered() {
        return snapshots.size();
    }

    /** What the drag found, when it is this participant's drag of the item on this map and has not paused too long. */
    private <T> @Nullable T find(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID itemId, Class<T> type) {
        Key key = new Key(actor.participantId(), itemId);
        Snapshot snapshot = snapshots.get(key);
        long now = clock.getAsLong();
        if (snapshot == null || !snapshot.sessionId().equals(sessionId) || !snapshot.mapId().equals(mapId)
                || !type.isInstance(snapshot.item()) || now - snapshot.usedAt() > FORGET_AFTER_MS) {
            return null;
        }
        // Kept going while the drag goes on; replaced only if it was not forgotten meanwhile.
        snapshots.replace(key, snapshot, new Snapshot(sessionId, mapId, snapshot.item(), now));
        return type.cast(snapshot.item());
    }

    private void forgetItem(@Nullable UUID itemId) {
        if (itemId != null) {
            snapshots.keySet().removeIf(key -> key.itemId().equals(itemId));
        }
    }

    /** The token, object or note the event is about, as its BoardEvent factory gives it; null for another event. */
    private static UUID itemOf(BoardEvent event) {
        return switch (event.type()) {
            case TOKEN_ADDED, TOKEN_MOVED, TOKEN_UPDATED -> event.token().id();
            case TOKEN_REMOVED -> event.tokenId();
            case OBJECT_ADDED, OBJECT_MOVED, OBJECT_UPDATED -> event.object().id();
            case OBJECT_REMOVED -> event.objectId();
            case NOTE_ADDED, NOTE_MOVED, NOTE_UPDATED -> event.note().id();
            case NOTE_REMOVED -> event.noteId();
            default -> null;
        };
    }

}
