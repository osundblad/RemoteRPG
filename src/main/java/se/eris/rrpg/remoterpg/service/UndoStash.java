package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.Wall;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * What was deleted from the maps lately, kept in memory so the one who deleted it can put it back (undo): the deleted
 * entities as they were, detached, under the undo id the client sent with the deletion. Deletions sent with the same
 * id are kept together and put back together. Each is kept for {@code rrpg.undo.keep} (30 minutes unless set), and a
 * campaign keeps its {@code rrpg.undo.max-per-session} newest (50 unless set); a restart forgets them all, as it should
 * for an undo.
 */
@Component
public class UndoStash {

    /** Deleted things of one undo id, all on one map of one campaign, deleted by one participant. */
    public static final class Deleted {
        final UUID sessionId;
        final UUID mapId;
        final UUID actorId;
        Instant at;
        final List<Token> tokens = new ArrayList<>();
        /** Character sheets deleted with the last token of their character. */
        final List<CharacterSheet> sheets = new ArrayList<>();
        final List<MapObject> objects = new ArrayList<>();
        final List<Note> notes = new ArrayList<>();
        final List<Stroke> strokes = new ArrayList<>();
        final List<Wall> walls = new ArrayList<>();
        /** Walls made by the deletion (what was left of a wall erased in part), removed again when it is undone. */
        final List<UUID> addedWalls = new ArrayList<>();

        Deleted(UUID sessionId, UUID mapId, UUID actorId, Instant at) {
            this.sessionId = sessionId;
            this.mapId = mapId;
            this.actorId = actorId;
            this.at = at;
        }

        public UUID mapId() {
            return mapId;
        }
    }

    private final Duration keep;
    private final int maxPerSession;
    private final Clock clock;
    private final Map<UUID, Deleted> byUndoId = new ConcurrentHashMap<>();

    @Autowired
    public UndoStash(@Value("${rrpg.undo.keep:30m}") Duration keep,
                     @Value("${rrpg.undo.max-per-session:50}") int maxPerSession) {
        this(keep, maxPerSession, Clock.systemUTC());
    }

    UndoStash(Duration keep, int maxPerSession, Clock clock) {
        this.keep = keep;
        this.maxPerSession = maxPerSession;
        this.clock = clock;
    }

    /**
     * Where to keep what a deletion with {@code undoId} deletes: the entry already kept under it (a further deletion
     * of the same undo, by the same participant on the same map), or a new one; null without an undo id, when nothing
     * is kept. An undo id already used for something else is refused.
     */
    synchronized Deleted entry(UUID undoId, UUID sessionId, UUID mapId, UUID actorId) {
        if (undoId == null) {
            return null;
        }
        Deleted existing = byUndoId.get(undoId);
        if (existing != null) {
            if (!existing.sessionId.equals(sessionId) || !existing.mapId.equals(mapId)
                    || !existing.actorId.equals(actorId)) {
                throw Errors.badRequest("That undo id is in use");
            }
            existing.at = clock.instant();
            return existing;
        }
        Deleted created = new Deleted(sessionId, mapId, actorId, clock.instant());
        byUndoId.put(undoId, created);
        dropOldest(sessionId);
        return created;
    }

    /**
     * Takes what was deleted with {@code undoId}, for putting it back: only the participant who deleted it may, in the
     * campaign it was deleted from. Refused (404) when nothing is kept under it, any more.
     */
    synchronized Deleted take(UUID undoId, UUID sessionId, UUID actorId) {
        if (undoId == null) {
            throw Errors.badRequest("Undo id is required");
        }
        Deleted deleted = byUndoId.get(undoId);
        if (deleted == null || isExpired(deleted)) {
            byUndoId.remove(undoId);
            throw Errors.notFound("Too late to undo that: it is no longer kept");
        }
        if (!deleted.sessionId.equals(sessionId) || !deleted.actorId.equals(actorId)) {
            throw Errors.forbidden("Only the one who deleted it can put it back");
        }
        byUndoId.remove(undoId);
        return deleted;
    }

    /** Forgets what has been kept too long. */
    @Scheduled(fixedRate = 60_000)
    public void sweep() {
        byUndoId.values().removeIf(this::isExpired);
    }

    private boolean isExpired(Deleted deleted) {
        return deleted.at.plus(keep).isBefore(clock.instant());
    }

    /** Keeps the campaign's newest {@link #maxPerSession}. */
    private void dropOldest(UUID sessionId) {
        List<Map.Entry<UUID, Deleted>> ofSession = byUndoId.entrySet().stream()
                .filter(e -> e.getValue().sessionId.equals(sessionId))
                .sorted(Comparator.comparing((Map.Entry<UUID, Deleted> e) -> e.getValue().at))
                .toList();
        for (int i = 0; i < ofSession.size() - maxPerSession; i++) {
            byUndoId.remove(ofSession.get(i).getKey());
        }
    }
}
