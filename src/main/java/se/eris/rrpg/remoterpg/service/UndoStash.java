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
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.stream.Collectors;

/**
 * What was deleted from the maps lately, and the pictures of maps the GM replaced or removed, kept in memory so the one
 * who deleted it can put it back (undo): the deleted entities as they were, detached, under the undo id the client sent
 * with the deletion. Deletions sent with the same id are kept together and put back together. Each is kept for
 * {@code rrpg.undo.keep} (30 minutes unless set), and each participant keeps their {@code
 * rrpg.undo.max-per-participant} newest (50 unless set); a restart forgets them all, as it should for an undo.
 * <p>
 * What is kept is also bounded by its size, roughly in characters (see {@link Deleted#size()}): a campaign keeps
 * up to {@code rrpg.undo.max-session-size} (5,000,000 unless set), of which the participant who keeps the most loses
 * their oldest first, so that nobody pushes out what others keep with much of their own; and all campaigns together up to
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
        /** The lists below of things that come back with their ids. */
        private final Map<Kind<?>, Things<?>> byKind = new HashMap<>();
        final List<Token> tokens = things(Kinds.TOKEN);
        /** Character sheets deleted with the last token of their character. */
        final List<CharacterSheet> sheets = new CopyOnWriteArrayList<>();
        final List<MapObject> objects = things(Kinds.MAP_OBJECT);
        final List<MapFloor> floors = things(Kinds.MAP_FLOOR);
        final List<Note> notes = things(Kinds.NOTE);
        final List<Stroke> strokes = things(Kinds.STROKE);
        /** Drawings made by the deletion (what was left of one erased in part), removed again when it is undone. */
        final List<UUID> addedStrokes = new CopyOnWriteArrayList<>();
        final List<Wall> walls = things(Kinds.WALL);
        /** Walls made by the deletion (what was left of a wall erased in part), removed again when it is undone. */
        final List<UUID> addedWalls = new CopyOnWriteArrayList<>();
        /** Handouts, which are on no map: kept on their own, with no map. */
        final List<Handout> handouts = things(Kinds.HANDOUT);
        /** Clocks, which are on no map either. */
        final List<se.eris.rrpg.remoterpg.domain.Clock> clocks = things(Kinds.CLOCK);
        /** The PC or NPC that took stairs; null for anything else. */
        volatile @Nullable StairsTaken stairsTaken;
        /** The ends of stairs the GM made; empty for a deletion. */
        final List<StairsMade> stairsMade = new CopyOnWriteArrayList<>();
        /** The map's picture as it was before the GM replaced or removed it; null when it was not changed. */
        volatile @Nullable Picture picture;

        /** How many undos are putting it back at the moment: it is kept until they are done. */
        int takenUp;

        Deleted(UUID sessionId, UUID mapId, UUID actorId, Instant at) {
            this.sessionId = sessionId;
            this.mapId = mapId;
            this.actorId = actorId;
            this.at = at;
        }

        public UUID mapId() {
            return mapId;
        }

        private Keeper keeper() {
            return new Keeper(sessionId, actorId);
        }

        private <E> List<E> things(Kind<E> kind) {
            Things<E> things = new Things<>(kind.idOf());
            byKind.put(kind, things);
            return things;
        }

        /** Whether the thing of this kind with the id comes back when this is undone. */
        boolean keeps(Kind<?> kind, UUID id) {
            Things<?> things = byKind.get(kind);
            return things != null && things.ids.contains(id);
        }

        /**
         * About how much memory it holds, in characters: the texts it keeps (drawings' points, notes, descriptions,
         * imported sheets) and a fixed amount for each thing besides, and for itself, so that there are not too many
         * with nothing in them. Stairs taken count nothing: they are small, and have a limit of their own.
         */
        long size() {
            if (stairsTaken != null) {
                return 0;
            }
            long size = ENTRY_SIZE;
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
            for (Wall wall : walls) {
                size += length(wall.getBends());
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

        /** Whether it is PCs and NPCs, with their sheets, and nothing else of a map. */
        boolean isOfTokensAlone() {
            return !tokens.isEmpty() && objects.isEmpty() && floors.isEmpty() && notes.isEmpty() && strokes.isEmpty()
                    && addedStrokes.isEmpty() && walls.isEmpty() && addedWalls.isEmpty() && !isAlone();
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

    /** Deleted things of a kind: the id of each is among {@link #ids} before it is in the list. */
    private static final class Things<E> extends CopyOnWriteArrayList<E> {

        private static final long serialVersionUID = 1L;

        private final transient Set<UUID> ids = ConcurrentHashMap.newKeySet();
        private final transient Function<E, UUID> idOf;

        Things(Function<E, UUID> idOf) {
            this.idOf = idOf;
        }

        @Override
        public boolean add(E thing) {
            ids.add(idOf.apply(thing));
            return super.add(thing);
        }

        @Override
        public boolean addAll(Collection<? extends E> things) {
            things.forEach(thing -> ids.add(idOf.apply(thing)));
            return super.addAll(things);
        }

        @Override
        public boolean removeIf(Predicate<? super E> filter) {
            return super.removeIf(thing -> {
                boolean goes = filter.test(thing);
                if (goes) {
                    ids.remove(idOf.apply(thing));
                }
                return goes;
            });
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
        @NonNull Picture replacing(Map<UUID, UUID> replaced, Map<String, String> shownNow) {
            Board merged = board == null || board.left() == null ? board
                    : board.leaving(board.left()
                    .showing(ImageReferences.replacing(replaced, board.left().imageId()), shownNow));
            return new Picture(ImageReferences.replacing(replaced, imageId), scale, offsetX, offsetY, merged);
        }

        /** Whether it is of the picture, or of a board left with it. */
        boolean shows(UUID otherImageId) {
            return otherImageId.equals(imageId)
                    || board != null && board.left() != null && otherImageId.equals(board.left().imageId());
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

        /** The same with another picture, and what explored land showed as {@code shownNow} gives it now, if it does. */
        @NonNull Left showing(UUID otherImageId, Map<String, String> shownNow) {
            return new Left(otherImageId, width, height, shownNow.getOrDefault(shown, shown));
        }
    }

    /** How many stairs moves are kept for a participant: anybody with a PC makes them, and each takes up a place. */
    static final int MAX_STAIRS_TAKEN = 10;
    /** What each deletion counts, however little it is. */
    static final long ENTRY_SIZE = 1_000;
    static final long MAX_SESSION_SIZE = 5_000_000;
    static final long MAX_TOTAL_SIZE = 50_000_000;

    private final Duration keep;
    private final int maxPerParticipant;
    private final long maxSessionSize;
    private final long maxTotalSize;
    private final Clock clock;
    private final Map<UUID, Deleted> byUndoId = new ConcurrentHashMap<>();
    /** How many deletions were let go of as they were put back, counted before they are. */
    private final AtomicLong putBack = new AtomicLong();

    @Autowired
    public UndoStash(@Value("${rrpg.undo.keep:30m}") Duration keep,
                     @Value("${rrpg.undo.max-per-participant:50}") int maxPerParticipant,
                     @Value("${rrpg.undo.max-session-size:" + MAX_SESSION_SIZE + "}") long maxSessionSize,
                     @Value("${rrpg.undo.max-total-size:" + MAX_TOTAL_SIZE + "}") long maxTotalSize) {
        this(keep, maxPerParticipant, maxSessionSize, maxTotalSize, Clock.systemUTC());
    }

    UndoStash(Duration keep, int maxPerParticipant, Clock clock) {
        this(keep, maxPerParticipant, MAX_SESSION_SIZE, MAX_TOTAL_SIZE, clock);
    }

    UndoStash(Duration keep, int maxPerParticipant, long maxSessionSize, long maxTotalSize, Clock clock) {
        this.keep = keep;
        this.maxPerParticipant = maxPerParticipant;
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

    /** The characters of those of the campaign's deleted tokens that are such, and may be put back still. */
    @NonNull Set<UUID> characters(UUID sessionId, Predicate<Token> which) {
        Instant oldest = clock.instant().minus(keep);
        return byUndoId.values().stream()
                .filter(kept -> kept.sessionId.equals(sessionId) && !kept.at.isBefore(oldest))
                .flatMap(kept -> kept.tokens.stream()).filter(which)
                .map(Token::getCharacterId).collect(Collectors.toSet());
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
        dropOldest(created);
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
     * What {@link #peek} gives, for putting it back: it is kept, however old it gets and however much there is, until
     * {@link #release}, which the caller calls once the undo is over, whether it succeeded or not.
     */
    synchronized Deleted takeUp(UUID undoId, UUID sessionId, UUID actorId) {
        Deleted deleted = peek(undoId, sessionId, actorId);
        deleted.takenUp++;
        return deleted;
    }

    /** An undo that took it up is over. */
    synchronized void release(Deleted deleted) {
        deleted.takenUp--;
    }

    /**
     * Forgets what {@link #peek} gave, once it has been put back, so a later undo of it finds nothing (404). Nothing
     * happens when it is no longer kept, for example when it was forgotten for its age meanwhile.
     */
    synchronized void forget(UUID undoId, Deleted deleted) {
        putBack.incrementAndGet();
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

    /** The campaign's deleted walls that {@code wanted} takes, as they were, while they can still be put back. */
    public List<Wall> deletedWalls(UUID sessionId, Predicate<Wall> wanted) {
        return byUndoId.values().stream().filter(d -> d.sessionId.equals(sessionId))
                .flatMap(d -> d.walls.stream()).filter(wanted).toList();
    }

    /**
     * Points the campaign's deleted tokens, objects, floors and handouts that show one of the pictures {@code replaced}
     * maps at the one it maps it to, and the maps' pictures kept, now that duplicates were merged: put back, they show
     * the picture kept. {@code shownNow} gives, for what explored land showed of a map before ({@link
     * FogService#shownOnExploredLand}), what it shows now that only the pictures of its things are others.
     */
    public synchronized void replaceImages(UUID sessionId, Map<UUID, UUID> replaced, Map<String, String> shownNow) {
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
                deleted.picture = picture.replacing(replaced, shownNow);
            }
        }
    }

    /** The maps a board is kept of, with the fog it had, for which it counts what explored land shows of them. */
    synchronized Set<UUID> mapsOfBoards(UUID sessionId) {
        return byUndoId.values().stream().filter(deleted -> deleted.sessionId.equals(sessionId)
                        && deleted.picture != null && deleted.picture.board() != null
                        && deleted.picture.board().left() != null)
                .map(Deleted::mapId).collect(Collectors.toSet());
    }

    /**
     * Whether something but a token that undo can bring back shows the campaign's picture: a map, an object, a floor or
     * a handout.
     */
    synchronized boolean showsBesidesTokens(UUID sessionId, UUID imageId) {
        return byUndoId.values().stream().filter(deleted -> deleted.sessionId.equals(sessionId))
                .anyMatch(deleted -> deleted.picture != null && deleted.picture.shows(imageId)
                        || deleted.objects.stream().anyMatch(object -> imageId.equals(object.getImageId())
                        || imageId.equals(object.getOverheadImageId()))
                        || deleted.floors.stream().anyMatch(floor -> imageId.equals(floor.getImageId()))
                        || deleted.handouts.stream().anyMatch(handout -> imageId.equals(handout.getImageId())));
    }

    /**
     * Whether a new thing of a kind may get the id: none has it at this moment, as {@code exists} tells, and none with
     * it is kept, of whichever campaign, as that could not be put back then. A deletion keeps the thing before it is committed, so
     * what is no longer there is kept by then; unless an undo brought it back since, and let go of it: then it is
     * looked for again.
     */
    boolean isFree(Kind<?> kind, UUID id, BooleanSupplier exists) {
        long before = putBack.get();
        boolean free = isFreeNow(kind, id, exists);
        if (!free || putBack.get() == before) {
            return free;
        }
        synchronized (this) {
            // Nothing is let go of meanwhile
            return isFreeNow(kind, id, exists);
        }
    }

    private boolean isFreeNow(Kind<?> kind, UUID id, BooleanSupplier exists) {
        return !exists.getAsBoolean() && byUndoId.values().stream().noneMatch(kept -> kept.keeps(kind, id));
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
        return deleted.takenUp == 0 && deleted.at.plus(keep).isBefore(clock.instant());
    }

    /**
     * Forgets deletions until each campaign keeps at most {@link #maxSessionSize}, and all of them at most {@link
     * #maxTotalSize}: of the campaign keeping the most, the participant who keeps the most loses their oldest first.
     * Never {@code current}, the one being added to now, nor one being put back: when only those are left of theirs,
     * it stays too much until the next deletion or the sweep, rather than others losing what they keep. Deletions grow
     * after they are handed out, so this runs before each new deletion is kept, and in the sweep.
     */
    private void trim(@Nullable Deleted current) {
        Trimming all = new Trimming(byUndoId, current);
        for (UUID sessionId : List.copyOf(all.perSession.keySet())) {
            while (all.perSession.get(sessionId) > maxSessionSize && all.forgetOneOf(sessionId)) {
                // one less
            }
        }
        while (all.total > maxTotalSize && all.forgetOneOf(all.sessionKeepingMost())) {
            // one less
        }
    }

    /** What all keep, by campaign and participant, while some of it is forgotten. */
    private static final class Trimming {

        private final Map<UUID, Deleted> byUndoId;
        /** Each participant's deletions that may go, oldest first. */
        private final Map<Keeper, Deque<Sized>> mayGo = new HashMap<>();
        private final Map<Keeper, Long> perKeeper = new HashMap<>();
        private final Map<UUID, Long> perSession = new HashMap<>();
        private final Map<UUID, Instant> oldest = new HashMap<>();
        private long total;

        Trimming(Map<UUID, Deleted> byUndoId, @Nullable Deleted current) {
            this.byUndoId = byUndoId;
            List<Sized> oldestFirst = byUndoId.entrySet().stream()
                    .map(e -> new Sized(e.getKey(), e.getValue(), e.getValue().size()))
                    .sorted(Comparator.comparing((Sized kept) -> kept.deleted().at)).toList();
            for (Sized kept : oldestFirst) {
                Deleted deleted = kept.deleted();
                count(deleted, kept.size());
                oldest.putIfAbsent(deleted.sessionId, deleted.at);
                Deque<Sized> theirs = mayGo.computeIfAbsent(deleted.keeper(), _ -> new ArrayDeque<>());
                if (deleted != current && deleted.stairsTaken == null && deleted.takenUp == 0) {
                    theirs.add(kept);
                }
            }
        }

        private void count(Deleted deleted, long size) {
            perKeeper.merge(deleted.keeper(), size, Long::sum);
            perSession.merge(deleted.sessionId, size, Long::sum);
            total += size;
        }

        /** The campaign keeping the most; of two keeping as much, the one with the older deletion. */
        UUID sessionKeepingMost() {
            return Collections.max(perSession.keySet(),
                    Comparator.comparing((UUID id) -> perSession.get(id))
                            .thenComparing(oldest::get, Comparator.reverseOrder()));
        }

        /** Forgets the oldest of the participant who keeps the most in the campaign; false when none of it may go. */
        boolean forgetOneOf(UUID sessionId) {
            Keeper most = Collections.max(perKeeper.keySet().stream()
                    .filter(keeper -> keeper.sessionId().equals(sessionId)).toList(), Comparator.comparing(perKeeper::get));
            Sized goes = mayGo.get(most).pollFirst();
            if (goes == null) {
                return false;
            }
            byUndoId.remove(goes.undoId());
            count(goes.deleted(), -goes.size());
            return true;
        }
    }

    /** Whose deletions are counted together: a participant's of a campaign. */
    private record Keeper(UUID sessionId, UUID actorId) {
    }

    /** What is kept under an undo id, and how much it is. */
    private record Sized(UUID undoId, Deleted deleted, long size) {
    }

    /**
     * Keeps the newest {@link #maxPerParticipant} of the one who made this one, the stairs taken aside, which have a
     * limit of their own.
     */
    private void dropOldest(Deleted newest) {
        List<Map.Entry<UUID, Deleted>> theirs = byUndoId.entrySet().stream()
                .filter(e -> e.getValue().keeper().equals(newest.keeper()) && e.getValue().stairsTaken == null
                        && e.getValue().takenUp == 0)
                .sorted(Comparator.comparing((Map.Entry<UUID, Deleted> e) -> e.getValue().at))
                .toList();
        for (int i = 0; i < theirs.size() - maxPerParticipant; i++) {
            byUndoId.remove(theirs.get(i).getKey());
        }
    }
}
