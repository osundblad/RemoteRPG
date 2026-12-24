package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Handout;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.ObjectFrame;
import se.eris.rrpg.remoterpg.domain.StairsWay;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

/**
 * What was deleted from the maps lately, and the pictures of maps the GM replaced or removed, kept in memory so the one who deleted it can put it back (undo): the deleted
 * entities as they were, detached, under the undo id the client sent with the deletion. Deletions sent with the same
 * id are kept together and put back together. Each is kept for {@code rrpg.undo.keep} (30 minutes unless set), and a
 * campaign keeps its {@code rrpg.undo.max-per-session} newest (50 unless set); a restart forgets them all, as it should
 * for an undo.
 * <p>
 * What is kept is also bounded by its size, roughly in characters (see {@link Deleted#size()}): a campaign keeps its
 * newest deletions up to {@code rrpg.undo.max-session-size} (5,000,000 unless set), and all campaigns together up to
 * {@code rrpg.undo.max-total-size} (50,000,000 unless set). A drawing cleared with thousands of long strokes may be
 * too large to keep; undoing it is then too late, as for one kept too long.
 */
@Component
public class UndoStash {

    /**
     * Deleted things of one undo id, all on one map of one campaign (or on none: handouts, clocks), deleted by one participant. The lists are filled
     * by the deletion after {@link #entry} has handed it out, outside this stash's lock, while {@link #trim} measures
     * every entry for any campaign's deletion or the sweep: so they are lists that may be read while they grow (a copy
     * is made for each addition, and deletions add a few things at a time).
     */
    public static final class Deleted {
        final UUID sessionId;
        final UUID mapId;
        final UUID actorId;
        Instant at;
        final List<Token> tokens = new CopyOnWriteArrayList<>();
        /** Character sheets deleted with the last token of their character. */
        final List<CharacterSheet> sheets = new CopyOnWriteArrayList<>();
        final List<MapObject> objects = new CopyOnWriteArrayList<>();
        final List<MapFloor> floors = new CopyOnWriteArrayList<>();
        final List<Note> notes = new CopyOnWriteArrayList<>();
        final List<Stroke> strokes = new CopyOnWriteArrayList<>();
        /** Drawings made by the deletion (what was left of one erased in part), removed again when it is undone. */
        final List<UUID> addedStrokes = new CopyOnWriteArrayList<>();
        final List<Wall> walls = new CopyOnWriteArrayList<>();
        /** Walls made by the deletion (what was left of a wall erased in part), removed again when it is undone. */
        final List<UUID> addedWalls = new CopyOnWriteArrayList<>();
        /** Handouts, which are on no map: kept on their own, with no map. */
        final List<Handout> handouts = new CopyOnWriteArrayList<>();
        /** Clocks, which are on no map either. */
        final List<se.eris.rrpg.remoterpg.domain.Clock> clocks = new CopyOnWriteArrayList<>();
        /** The PC or NPC that took stairs; null for anything else. */
        volatile @Nullable StairsTaken stairsTaken;
        /** The ends of stairs the GM made; empty for a deletion. */
        final List<StairsMade> stairsMade = new CopyOnWriteArrayList<>();
        /** The map's picture as it was before the GM replaced or removed it; null when it was not changed. */
        volatile @Nullable Picture picture;

        Deleted(UUID sessionId, UUID mapId, UUID actorId, Instant at) {
            this.sessionId = sessionId;
            this.mapId = mapId;
            this.actorId = actorId;
            this.at = at;
        }

        public UUID mapId() {
            return mapId;
        }

        /**
         * About how much memory it holds, in characters: the texts it keeps (drawings' points, notes, descriptions,
         * imported sheets) and a fixed amount for each thing besides. Stairs taken count nothing: they are small, and
         * have a limit of their own.
         */
        long size() {
            long size = 0;
            for (Token token : tokens) {
                size += 500 + length(token.getDescription());
            }
            for (CharacterSheet sheet : sheets) {
                size += 1_000 + length(sheet.getDescription()) + length(sheet.getSource());
            }
            for (Note note : notes) {
                size += 200 + length(note.getTitle()) + length(note.getPlayerText()) + length(note.getGmText());
            }
            for (Stroke stroke : strokes) {
                size += 100 + length(stroke.getPoints());
            }
            for (MapFloor floor : floors) {
                size += 300 + length(floor.getPoints());
            }
            for (Handout handout : handouts) {
                size += 200 + length(handout.getTitle()) + length(handout.getPlayerText())
                        + length(handout.getGmText()) + 40L * handout.getPlayers().size();
            }
            for (se.eris.rrpg.remoterpg.domain.Clock clock : clocks) {
                size += 200 + length(clock.getName());
            }
            Picture kept = picture;
            if (kept != null) {
                size += kept.size();
            }
            return size + 200L * stairsMade.size() + 300L * objects.size()
                    + 100L * walls.size() + 50L * addedWalls.size() + 50L * addedStrokes.size();
        }

        private static long length(@Nullable String text) {
            return text == null ? 0 : text.length();
        }

        /** Whether nothing is left to put back. */
        boolean isEmpty() {
            return tokens.isEmpty() && sheets.isEmpty() && objects.isEmpty() && floors.isEmpty() && notes.isEmpty()
                    && strokes.isEmpty() && addedStrokes.isEmpty() && walls.isEmpty() && addedWalls.isEmpty()
                    && handouts.isEmpty() && clocks.isEmpty() && stairsTaken == null
                    && stairsMade.isEmpty() && picture == null;
        }

        /** Whether it is undone on its own, so that nothing more is kept under its undo id. */
        boolean isAlone() {
            return picture != null || stairsTaken != null || !stairsMade.isEmpty();
        }

        /** Whether putting it back can change what the PCs see: PCs, lights, walls and such objects. */
        boolean affectsVision() {
            return tokens.stream().anyMatch(Token::affectsVision)
                    || !walls.isEmpty() || !addedWalls.isEmpty()
                    || objects.stream().anyMatch(MapObject::affectsVision);
        }
    }

    /**
     * A token that took stairs: which, to which other end, where the two lay, where it stood and where it arrived.
     *
     * @param endRevealed whether the other end was shown to the players then
     */
    record StairsTaken(UUID tokenId, UUID stairsId, ObjectFrame stairsAt, StairsWay way, UUID endId, ObjectFrame endAt,
                       boolean endRevealed, BoardPoint from, BoardPoint to) {
    }

    /** An end of stairs the GM made: the way and tag the object got, and whether it was made for them. */
    record StairsMade(UUID objectId, StairsWay goes, String tag, boolean isNew) {
    }

    /**
     * A map's picture as it was before the GM replaced or removed it: the picture (null for none), its scale and offset,
     * and, when the change gave the board the new picture's size, the board as it was (null when it kept its size).
     */
    record Picture(UUID imageId, double scale, int offsetX, int offsetY, Board board) {

        /** The map's picture as it is now, with the board as it is now when the change will resize it. */
        static @NonNull Picture of(GameMap map, Board board) {
            return new Picture(map.getMapImageId(), map.getImageScale(), map.getImageOffsetX(), map.getImageOffsetY(),
                    board);
        }

        /** The same with another picture: none, for one the campaign deleted, or the one a duplicate was merged into. */
        @NonNull Picture showing(UUID otherImageId) {
            return new Picture(otherImageId, scale, offsetX, offsetY, board);
        }

        /** The same, now that duplicates were merged: each picture in it is the one it was merged into, if any. */
        @NonNull Picture replacing(Map<UUID, UUID> replaced) {
            Board merged = board == null || board.left() == null ? board
                    : board.leaving(board.left().showing(ImageReferences.replacing(replaced, board.left().imageId())));
            return new Picture(ImageReferences.replacing(replaced, imageId), scale, offsetX, offsetY, merged);
        }

        /** The same without the fog state kept with the board, which putting it back then starts over. */
        @NonNull Picture withoutFog() {
            return board == null || board.fog() == null ? this : new Picture(imageId, scale, offsetX, offsetY,
                    new Board(board.originX(), board.originY(), board.width(), board.height(), null, board.left()));
        }

        /** About how much memory it holds, in characters (as {@link Deleted#size()}). */
        long size() {
            return 300 + (board == null || board.fog() == null ? 0 : board.fog().size());
        }
    }

    /**
     * The board of a map before a new picture gave it its own size: its top left corner and size, its fog state then
     * (null when it had none), and the picture the change {@code left} on the map. The fog state fits the board only
     * as long as the map has nothing else since: putting it back over another picture, another board or a fog started
     * over would show the players what was explored of something else.
     */
    record Board(int originX, int originY, int width, int height, FogService.Bitmaps fog, Left left) {

        static @NonNull Board of(GameMap map, FogService.Bitmaps fog, Left left) {
            return new Board(map.getOriginX(), map.getOriginY(), map.getWorldWidth(), map.getWorldHeight(), fog,
                    left);
        }

        @NonNull Board leaving(Left other) {
            return new Board(originX, originY, width, height, fog, other);
        }
    }

    /**
     * The picture a change gave a map, on the board it gave it: the picture's own size, from the top left corner (as
     * {@link MapService} makes a new picture's board); and what explored land showed on the map then (see {@link
     * FogService#shownOnExploredLand}).
     */
    record Left(UUID imageId, int width, int height, String shown) {

        /**
         * Whether the map still shows that picture on that board, with the same things on it that explored land shows:
         * {@code shownNow} is what it shows now. Anything added or changed there since was added where nothing was
         * explored, so what was explored before the change no longer fits the map.
         */
        boolean isOn(GameMap map, String shownNow) {
            return imageId.equals(map.getMapImageId()) && map.getOriginX() == 0 && map.getOriginY() == 0
                    && map.getWorldWidth() == width && map.getWorldHeight() == height && shown.equals(shownNow);
        }

        @NonNull Left showing(UUID otherImageId) {
            return new Left(otherImageId, width, height, shown);
        }
    }

    /** How many stairs moves are kept for a participant: anybody with a PC makes them, and each takes up a place. */
    static final int MAX_STAIRS_TAKEN = 10;
    static final long MAX_SESSION_SIZE = 5_000_000;
    static final long MAX_TOTAL_SIZE = 50_000_000;

    private final Duration keep;
    private final int maxPerSession;
    private final long maxSessionSize;
    private final long maxTotalSize;
    private final Clock clock;
    private final Map<UUID, Deleted> byUndoId = new ConcurrentHashMap<>();

    @Autowired
    public UndoStash(@Value("${rrpg.undo.keep:30m}") Duration keep,
                     @Value("${rrpg.undo.max-per-session:50}") int maxPerSession,
                     @Value("${rrpg.undo.max-session-size:" + MAX_SESSION_SIZE + "}") long maxSessionSize,
                     @Value("${rrpg.undo.max-total-size:" + MAX_TOTAL_SIZE + "}") long maxTotalSize) {
        this(keep, maxPerSession, maxSessionSize, maxTotalSize, Clock.systemUTC());
    }

    UndoStash(Duration keep, int maxPerSession, Clock clock) {
        this(keep, maxPerSession, MAX_SESSION_SIZE, MAX_TOTAL_SIZE, clock);
    }

    UndoStash(Duration keep, int maxPerSession, long maxSessionSize, long maxTotalSize, Clock clock) {
        this.keep = keep;
        this.maxPerSession = maxPerSession;
        this.maxSessionSize = maxSessionSize;
        this.maxTotalSize = maxTotalSize;
        this.clock = clock;
    }

    /**
     * Keeps what a deletion with {@code undoId} by the actor deleted, for them to put back: {@code add} puts it in the
     * entry (see {@link #entry}). Nothing is kept without an undo id.
     */
    void keep(UUID undoId, ParticipantPrincipal actor, UUID sessionId, UUID mapId, Consumer<Deleted> add) {
        Deleted kept = entry(undoId, sessionId, mapId, actor.participantId());
        if (kept != null) {
            add.accept(kept);
        }
    }

    /**
     * Keeps a map's picture as it was before the actor replaced or removed it with {@code undoId}, for them to put back.
     * Unlike the deletions that {@link #keep} fills after the trim, it is all there at once, so it is measured with the
     * rest straight away. Nothing is kept without an undo id. An undo id already in use is refused: a picture change
     * is undone on its own, as its fog is worked out again from the board as it is stored.
     */
    synchronized void keepPicture(UUID undoId, ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                  Picture picture) {
        keepAlone(undoId, actor, sessionId, mapId, kept -> kept.picture = picture);
    }

    /**
     * Keeps that a token took stairs, for the actor to take it back. An undo id already in use is refused:
     * each move is undone on its own. Only the actor's latest {@value #MAX_STAIRS_TAKEN} are kept, beside what the
     * campaign's participants deleted, which going up and down never pushes out.
     */
    synchronized void keepStairsTaken(UUID undoId, ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                      StairsTaken taken) {
        requireUnused(undoId);
        if (undoId == null) {
            return;
        }
        Deleted kept = new Deleted(sessionId, mapId, actor.participantId(), clock.instant());
        kept.stairsTaken = taken;
        byUndoId.put(undoId, kept);
        byUndoId.entrySet().stream()
                .filter(e -> e.getValue().stairsTaken != null && e.getValue().sessionId.equals(sessionId)
                        && e.getValue().actorId.equals(actor.participantId()))
                .sorted(Comparator.comparing((Map.Entry<UUID, Deleted> e) -> e.getValue().at).reversed())
                .skip(MAX_STAIRS_TAKEN).map(Map.Entry::getKey).toList().forEach(byUndoId::remove);
    }

    /** Keeps the stairs the GM made, to take away again. An undo id already in use is refused. */
    synchronized void keepStairsMade(UUID undoId, ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                     List<StairsMade> made) {
        keepAlone(undoId, actor, sessionId, mapId, kept -> kept.stairsMade.addAll(made));
    }

    /** Keeps what is undone on its own (see {@link Deleted#isAlone}) under an undo id that nothing has. */
    private void keepAlone(UUID undoId, ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                           Consumer<Deleted> add) {
        requireUnused(undoId);
        Deleted kept = entry(undoId, sessionId, mapId, actor.participantId());
        if (kept != null) {
            add.accept(kept);
            trim(kept);
        }
    }

    /** Refuses an undo id that something is kept under already. */
    synchronized void requireUnused(@Nullable UUID undoId) {
        if (undoId != null && byUndoId.containsKey(undoId)) {
            throw Errors.badRequest("That undo id is in use");
        }
    }

    /**
     * Forgets the fog state kept with the map's pictures, now that the map's fog started over (the GM reset the
     * exploration, or another map was imported into it): putting a picture back then starts the fog over too, rather
     * than bring back what was explored before.
     */
    synchronized void forgetFog(UUID sessionId, UUID mapId) {
        for (Deleted deleted : byUndoId.values()) {
            Picture picture = deleted.picture;
            if (picture != null && deleted.sessionId.equals(sessionId) && mapId.equals(deleted.mapId)) {
                deleted.picture = picture.withoutFog();
            }
        }
    }

    /**
     * Where to keep what a deletion with {@code undoId} deletes: the entry already kept under it (a further deletion
     * of the same undo, by the same participant on the same map), or a new one; null without an undo id, when nothing
     * is kept. An undo id already used for something else, or for what is undone on its own, is refused.
     */
    synchronized @Nullable Deleted entry(@Nullable UUID undoId, UUID sessionId, UUID mapId, UUID actorId) {
        if (undoId == null) {
            return null;
        }
        Deleted existing = byUndoId.get(undoId);
        if (existing != null) {
            if (!existing.sessionId.equals(sessionId) || !Objects.equals(existing.mapId, mapId)
                    || !existing.actorId.equals(actorId) || existing.isAlone()) {
                throw Errors.badRequest("That undo id is in use");
            }
            existing.at = clock.instant();
            trim(existing);
            return existing;
        }
        Deleted created = new Deleted(sessionId, mapId, actorId, clock.instant());
        byUndoId.put(undoId, created);
        dropOldest(sessionId);
        trim(created);
        return created;
    }

    /**
     * What was deleted with {@code undoId}, left where it is, for checking whether it may be put back: only the
     * participant who deleted it may, in the campaign it was deleted from. Refused (404) when nothing is kept under it,
     * any more. {@link #forget} drops it once it has been put back, so a refusal, or an undo that fails, leaves it to
     * be undone later.
     */
    synchronized Deleted peek(UUID undoId, UUID sessionId, UUID actorId) {
        if (undoId == null) {
            throw Errors.badRequest("Undo id is required");
        }
        Deleted deleted = byUndoId.get(undoId);
        if (deleted == null || isExpired(deleted)) {
            byUndoId.remove(undoId);
            throw tooLate();
        }
        if (!deleted.sessionId.equals(sessionId) || !deleted.actorId.equals(actorId)) {
            throw Errors.forbidden("Only the one who deleted it can put it back");
        }
        return deleted;
    }

    /**
     * Forgets what {@link #peek} gave, once it has been put back, so a later undo of it finds nothing (404). Nothing
     * happens when it is no longer kept, for example when it was forgotten for its age meanwhile.
     */
    synchronized void forget(UUID undoId, Deleted deleted) {
        byUndoId.remove(undoId, deleted);
    }

    /**
     * Lets go of a picture of the campaign, now that it is deleted. Its deleted tokens, objects and handouts that show it
     * come back without it, and so does a map's picture that it was; its deleted floors with it as their texture are
     * forgotten, as a floor cannot be without one.
     * The rest of each deletion can still be put back; one left with nothing is forgotten, so undoing it is too late,
     * as for one kept too long.
     */
    public synchronized void forgetImage(UUID sessionId, UUID imageId) {
        byUndoId.values().removeIf(deleted -> {
            if (!deleted.sessionId.equals(sessionId)) {
                return false;
            }
            deleted.tokens.stream().filter(t -> imageId.equals(t.getImageId())).forEach(t -> t.setImageId(null));
            for (MapObject object : deleted.objects) {
                if (imageId.equals(object.getImageId())) {
                    object.setImageId(null);
                }
                if (imageId.equals(object.getOverheadImageId())) {
                    object.setOverheadImageId(null);
                }
            }
            deleted.handouts.stream().filter(h -> imageId.equals(h.getImageId())).forEach(h -> h.setImageId(null));
            Picture picture = deleted.picture;
            if (picture != null && imageId.equals(picture.imageId())) {
                deleted.picture = picture.showing(null);
            }
            return deleted.floors.removeIf(floor -> imageId.equals(floor.getImageId())) && deleted.isEmpty();
        });
    }

    /**
     * Points the campaign's deleted tokens, objects, floors and handouts that show one of the pictures {@code replaced}
     * maps at the one it maps it to, and the maps' pictures kept, now that duplicates were merged: put back, they show
     * the picture kept.
     */
    public synchronized void replaceImages(UUID sessionId, Map<UUID, UUID> replaced) {
        for (Deleted deleted : byUndoId.values()) {
            if (!deleted.sessionId.equals(sessionId)) {
                continue;
            }
            for (Token token : deleted.tokens) {
                token.setImageId(ImageReferences.replacing(replaced, token.getImageId()));
            }
            for (MapObject object : deleted.objects) {
                object.setImageId(ImageReferences.replacing(replaced, object.getImageId()));
                object.setOverheadImageId(ImageReferences.replacing(replaced, object.getOverheadImageId()));
            }
            for (MapFloor floor : deleted.floors) {
                floor.setImageId(ImageReferences.replacing(replaced, floor.getImageId()));
            }
            for (Handout handout : deleted.handouts) {
                handout.setImageId(ImageReferences.replacing(replaced, handout.getImageId()));
            }
            Picture picture = deleted.picture;
            if (picture != null) {
                deleted.picture = picture.replacing(replaced);
            }
        }
    }

    /** Forgets everything the campaign deleted, now that the campaign itself is deleted. */
    public synchronized void forgetCampaign(UUID sessionId) {
        byUndoId.values().removeIf(deleted -> deleted.sessionId.equals(sessionId));
    }

    private static RuntimeException tooLate() {
        return Errors.notFound("Too late to bring that back: it is no longer kept");
    }

    /** Forgets what has been kept too long, and the oldest of what has grown too large. */
    @Scheduled(fixedRate = 60_000)
    public synchronized void sweep() {
        byUndoId.values().removeIf(this::isExpired);
        trim(null);
    }

    private boolean isExpired(Deleted deleted) {
        return deleted.at.plus(keep).isBefore(clock.instant());
    }

    /**
     * Forgets deletions until each campaign keeps at most {@link #maxSessionSize}, its oldest first, and all of them at
     * most {@link #maxTotalSize}, the oldest of the campaign keeping the most first; never {@code current}, the one
     * being added to now, which is the newest. Deletions grow after they are handed out, so this runs before each new
     * deletion is kept, and in the sweep.
     */
    private void trim(Deleted current) {
        List<Map.Entry<UUID, Deleted>> oldestFirst = byUndoId.entrySet().stream()
                .sorted(Comparator.comparing((Map.Entry<UUID, Deleted> e) -> e.getValue().at))
                .toList();
        // Each campaign's kept deletions that may go (all but the current one), oldest first, and what each keeps
        Map<UUID, Deque<Map.Entry<UUID, Deleted>>> mayGo = new HashMap<>();
        Map<UUID, Long> sizes = new HashMap<>();
        Map<UUID, Long> perSession = new HashMap<>();
        long total = 0;
        for (Map.Entry<UUID, Deleted> e : oldestFirst) {
            Deleted deleted = e.getValue();
            long size = deleted.size();
            sizes.put(e.getKey(), size);
            perSession.merge(deleted.sessionId, size, Long::sum);
            total += size;
            if (deleted != current && deleted.stairsTaken == null) {
                mayGo.computeIfAbsent(deleted.sessionId, _ -> new ArrayDeque<>()).add(e);
            }
        }
        // A campaign over its own limit loses its oldest first
        for (Map.Entry<UUID, Deque<Map.Entry<UUID, Deleted>>> campaign : mayGo.entrySet()) {
            Deque<Map.Entry<UUID, Deleted>> kept = campaign.getValue();
            while (perSession.get(campaign.getKey()) > maxSessionSize && !kept.isEmpty()) {
                total -= drop(kept.removeFirst(), sizes, perSession);
            }
        }
        // Over the limit of all campaigns together, the campaign keeping the most loses its oldest first, so that a
        // few campaigns that keep much do not push out what the others keep
        while (total > maxTotalSize) {
            Deque<Map.Entry<UUID, Deleted>> most = mayGo.entrySet().stream()
                    .filter(campaign -> !campaign.getValue().isEmpty())
                    .max(Comparator.comparing((Map.Entry<UUID, Deque<Map.Entry<UUID, Deleted>>> campaign) ->
                                    perSession.get(campaign.getKey()))
                            // Of two keeping as much, the one with the older deletion
                            .thenComparing(campaign -> campaign.getValue().getFirst().getValue().at,
                                    Comparator.reverseOrder()))
                    .map(Map.Entry::getValue)
                    .orElse(null);
            if (most == null) {
                return;
            }
            total -= drop(most.removeFirst(), sizes, perSession);
        }
    }

    /** Forgets a kept deletion, counting it out of its campaign: how much it kept. */
    private long drop(Map.Entry<UUID, Deleted> e, Map<UUID, Long> sizes, Map<UUID, Long> perSession) {
        byUndoId.remove(e.getKey());
        long size = sizes.get(e.getKey());
        perSession.merge(e.getValue().sessionId, -size, Long::sum);
        return size;
    }

    /** Keeps the campaign's newest {@link #maxPerSession}, the stairs taken aside, which have a limit of their own. */
    private void dropOldest(UUID sessionId) {
        List<Map.Entry<UUID, Deleted>> ofSession = byUndoId.entrySet().stream()
                .filter(e -> e.getValue().sessionId.equals(sessionId) && e.getValue().stairsTaken == null)
                .sorted(Comparator.comparing((Map.Entry<UUID, Deleted> e) -> e.getValue().at))
                .toList();
        for (int i = 0; i < ofSession.size() - maxPerSession; i++) {
            byUndoId.remove(ofSession.get(i).getKey());
        }
    }
}
