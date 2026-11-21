package se.eris.rrpg.remoterpg.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.stream.Collectors;


/**
 * Fog of war: calculates what the PCs see right now (field of vision) and what they have ever seen (explored),
 * and tells the players only what follows from that.
 *
 * <p>The game master decides how often this runs: manually with the recalculate button, or automatically
 * whenever PCs, vision or walls change. Because moving a PC alone never reveals anything while automatic
 * recalculation is off, players cannot uncover the map by wandering around.
 */
@Service
@Transactional
public class FogService {

    private final GameMapRepository maps;
    private final FogStateRepository states;
    private final WallRepository walls;
    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final MapObjectRepository objects;
    private final ApplicationEventPublisher events;

    /**
     * What players currently know, per map. Dropped after every committed change and read again when next asked for;
     * after a recalculation it keeps what was computed instead (see {@link #invalidate}).
     */
    private final ConcurrentMap<UUID, Known> cache = new ConcurrentHashMap<>();
    /** What players know of a map that does not exist: nothing. */
    private static final Known UNKNOWN = new Known(false, FogContext.disabled(), true);
    /**
     * How many committed changes each map has had: what was loaded while a change committed may be from before it, and
     * must not stay in the cache. A map's count is what it has here plus {@link #forgotten}; both change only while
     * holding {@link #counting}, so a count never comes back to a value it had (see {@link #changeCount}).
     */
    private final Map<UUID, Long> changes = new HashMap<>();
    /**
     * The changes of the maps no longer counted in {@link #changes}, deleted ones, each with one more for its deletion;
     * counted into every map's count, so that dropping a deleted map's own count does not take its count back down.
     */
    private long forgotten;
    /** Held while {@link #changes} and {@link #forgotten} are read or changed. */
    private final Object counting = new Object();

    /**
     * Whether the players know about a map, the fog state they see on it, and whether the turns left on states are
     * kept from them.
     */
    private record Known(boolean revealed, FogContext fog, boolean stateTurnsHidden) {
    }

    private static final Logger LOG = LoggerFactory.getLogger(FogService.class);

    /** The automatic recalculations, one map at a time and merged (see {@link #autoRecalculate}). */
    private final CoalescingRunner<UUID> recalculations;
    /** Loads what the cache misses: a read-only transaction, or the caller's own. */
    private final TransactionTemplate readOnly;
    /** The campaign's tokens as last saved, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final WallCache wallCache;
    private final ObjectCache objectCache;

    public FogService(GameMapRepository maps, FogStateRepository states, WallRepository walls,
                      TokenRepository tokens, StrokeRepository strokes, MapObjectRepository objects,
                      ApplicationEventPublisher events, PlatformTransactionManager transactions,
                      @Qualifier("fogExecutor") Executor fogExecutor,
            TokenCache tokenCache, WallCache wallCache, ObjectCache objectCache) {
        this.tokenCache = tokenCache;
        this.wallCache = wallCache;
        this.objectCache = objectCache;
        this.maps = maps;
        this.states = states;
        this.walls = walls;
        this.tokens = tokens;
        this.strokes = strokes;
        this.objects = objects;
        this.events = events;
        this.readOnly = new TransactionTemplate(transactions);
        this.readOnly.setReadOnly(true);
        TransactionTemplate ownTransaction = new TransactionTemplate(transactions);
        ownTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.recalculations = new CoalescingRunner<>(fogExecutor, mapId -> {
            try {
                ownTransaction.executeWithoutResult(_ -> recalculateIfAutomatic(mapId));
            } catch (RuntimeException e) {
                LOG.warn("Recalculating the fog of war of map {} failed", mapId, e);
            }
        });
    }

    /**
     * The committed fog state of a map as the players see it. Served from memory: only a map the cache does not hold
     * yet is read, in a read-only transaction; so every relayed move filtered for the players costs no connection.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public FogContext context(UUID mapId) {
        return known(mapId).fog();
    }

    /** Whether the players currently know about the map. Unknown maps count as hidden. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean isRevealed(UUID mapId) {
        return known(mapId).revealed();
    }

    /**
     * Takes the map's fog turn for the rest of the transaction, then gives what the players know of its fog now. Every
     * change of the fog takes the turn before it reads what the players knew: two at once (the GM's and an automatic
     * one, say) then follow one another, and the second tells the players what changed since the first, rather than
     * since before either. Read from what is stored, not the cache, which learns of a change only after it commits.
     */
    public FogContext lockedContext(UUID mapId) {
        maps.lockForFog(mapId);
        return maps.findById(mapId).map(this::load).orElseGet(FogContext::disabled);
    }

    /** Whether the players are not told how many turns the states on the map's PCs and NPCs have left. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean stateTurnsHidden(UUID mapId) {
        return known(mapId).stateTurnsHidden();
    }

    private Known known(UUID mapId) {
        Known cached = cache.get(mapId);
        if (cached != null) {
            return cached;
        }
        long before = changeCount(mapId);
        Known loaded = readOnly.execute(_ -> maps.findById(mapId)
                .map(map -> new Known(map.isRevealed(), load(map), map.isStateTurnsGmOnly()))
                .orElse(null));
        if (loaded == null) {
            // Not kept: map ids come from clients too, and any number of made-up ones would fill the cache.
            return UNKNOWN;
        }
        cache.put(mapId, loaded);
        // A change committed while loading may have been read or not: it is not kept then (the next caller loads
        // again). A change is counted before its entry is removed, so either it is seen here or it removes this one.
        if (changeCount(mapId) != before) {
            cache.remove(mapId, loaded);
        }
        return loaded;
    }

    /**
     * How many committed changes the map has had so far (see {@link #changes}). It only grows: a deleted map's own
     * count is dropped, but added to {@link #forgotten}, which is part of every count. Other maps' counts grow with it,
     * which only means that what is loaded or computed at that moment is read again once more.
     */
    private long changeCount(UUID mapId) {
        synchronized (counting) {
            return changes.getOrDefault(mapId, 0L) + forgotten;
        }
    }

    /** How many maps have a count of their own, for tests: those that changed and were not deleted since. */
    int counted() {
        synchronized (counting) {
            return changes.size();
        }
    }

    @Order(1)
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void invalidate(FogChanged changed) {
        long counted = forget(changed.mapId());
        // A recalculation brings what it computed: kept, rather than read back, unless another change committed
        // since it began (then the next caller loads what is stored, which has every change in it).
        Fresh fresh = changed.fresh();
        if (fresh != null && counted == fresh.changesBefore() + 1) {
            cache.put(changed.mapId(), new Known(fresh.revealed(), fresh.fog(), fresh.stateTurnsHidden()));
        }
    }

    /**
     * What a recalculation computed, for the cache once it is committed: the fog, the map's flags as the
     * recalculation read them, and how many changes the map had had when it began (see {@link #changes}).
     */
    public record Fresh(FogContext fog, boolean revealed, boolean stateTurnsHidden, long changesBefore) {
    }

    /**
     * Counts a committed change of the map, then drops what the cache knows of it (see {@link #known}); gives the
     * count.
     */
    private long forget(UUID mapId) {
        long counted;
        synchronized (counting) {
            counted = changes.merge(mapId, 1L, Long::sum) + forgotten;
        }
        cache.remove(mapId);
        return counted;
    }

    /**
     * Forgets a deleted map: what the cache knows of it, and its own count, which goes into {@link #forgotten} with one
     * more for the deletion, so the map's count still grows (see {@link #known}).
     */
    private void drop(UUID mapId) {
        synchronized (counting) {
            Long counted = changes.remove(mapId);
            forgotten += (counted == null ? 0 : counted) + 1;
        }
        cache.remove(mapId);
    }

    /** Tells the cache that something about a map (its name, visibility) changed; a deleted one, see {@link #removeMaps}. */
    public void mapChanged(GameMap map) {
        events.publishEvent(new FogChanged(map.getSessionId(), map.getId(), null, null));
    }

    /**
     * Forgets deleted maps (one, or a whole campaign's), once their deletion commits: until then they are there for
     * everybody else, and what is read of them meanwhile may be kept, to be dropped with the rest at the commit. Nothing
     * of them is left in memory afterwards.
     */
    public void removeMaps(List<UUID> mapIds) {
        List<UUID> deleted = List.copyOf(mapIds);
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    deleted.forEach(FogService.this::drop);
                }
            });
        } else {
            deleted.forEach(this::drop);
        }
    }

    /**
     * Recalculates when the game master enabled automatic mode and fog is on. Called after PCs, vision, walls or
     * objects that block the view or are darkness change.
     * <p>
     * The recalculation runs once the change is committed, on a thread of its own, so the request that made the change
     * neither waits for it nor holds a database connection meanwhile; the players get the new fog a moment after the
     * change. The requests for a map are merged (see {@link CoalescingRunner}): however fast PCs move, a map is
     * recalculated one time after another, the last time with every change in it.
     */
    public void autoRecalculate(UUID mapId) {
        if (maps.findById(mapId).filter(map -> map.isFogEnabled() && map.isAutoRecalculateFog()).isEmpty()) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    recalculations.request(mapId);
                }
            });
        } else {
            recalculations.request(mapId);
        }
    }

    /** Whether no automatic recalculation is waiting or under way: everything asked for so far is done. */
    public boolean recalculationsDone() {
        return recalculations.idle();
    }

    /** The automatic recalculation itself, in a transaction of its own; the settings may have changed meanwhile. */
    private void recalculateIfAutomatic(UUID mapId) {
        long changesBefore = changeCount(mapId);
        FogContext before = lockedContext(mapId);
        maps.findById(mapId)
                .filter(map -> map.isFogEnabled() && map.isAutoRecalculateFog())
                .ifPresent(map -> recalculate(map, before, changesBefore, true));
    }

    /** The GM's "recalculate" button. */
    public void recalculateNow(UUID mapId) {
        long changesBefore = changeCount(mapId);
        FogContext before = lockedContext(mapId);
        GameMap map = maps.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
        if (!map.isFogEnabled()) {
            throw Errors.badRequest("Fog of war is not enabled");
        }
        // Sent even when nothing changed: the GM's button also brings every client up to date.
        recalculate(map, before, changesBefore, false);
    }

    /**
     * The GM's "reset exploration" button: forgets everything the players have ever seen. With automatic
     * recalculation the fog starts over from what the PCs can see right now; without it the players see nothing
     * until the GM recalculates. Drops the stored bitmaps, then broadcasts the loss of what is no longer visible.
     */
    public void resetExploration(UUID mapId) {
        long changesBefore = changeCount(mapId);
        FogContext before = lockedContext(mapId);
        GameMap map = maps.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
        if (!map.isFogEnabled()) {
            throw Errors.badRequest("Fog of war is not enabled");
        }
        states.findById(mapId).ifPresent(states::delete);
        states.flush();
        if (map.isAutoRecalculateFog()) {
            recalculate(map, before, changesBefore, false);
        } else {
            publish(map, before, load(map), null, null);
        }
    }

    /**
     * Reacts to changed fog rules. {@code before} is what the players saw before the change, captured by the caller
     * with {@link #lockedContext} before it modified the map.
     */
    public void onSettingsChanged(GameMap map, FogContext before, boolean wasFog, boolean wasAuto) {
        UUID sessionId = map.getSessionId();
        UUID id = map.getId();
        boolean fog = map.isFogEnabled();
        if (fog && (!wasFog || (map.isAutoRecalculateFog() && !wasAuto))) {
            recalculate(map, before, changeCount(id), false);
        } else if (!fog && wasFog) {
            // Everything is revealed again.
            FogUpdate update = diff(id, before, FogContext.disabled(), null, map.isStateTurnsGmOnly(), null);
            events.publishEvent(new FogChanged(sessionId, id, BoardEvent.fogUpdated(id, FogUpdate.stateOnly(null)),
                    BoardEvent.fogUpdated(id, update)));
        } else {
            events.publishEvent(new FogChanged(sessionId, id, null, null));
        }
    }

    /**
     * A new board size makes the old bitmaps meaningless: forget them and start over. {@code before} is what the
     * players saw, captured by the caller with {@link #lockedContext} before it modified the map.
     */
    public void onWorldSizeChanged(GameMap map, FogContext before) {
        long changesBefore = changeCount(map.getId());
        states.findById(map.getId()).ifPresent(states::delete);
        states.flush();
        if (map.isFogEnabled()) {
            recalculate(map, before, changesBefore, false);
        } else {
            events.publishEvent(new FogChanged(map.getSessionId(), map.getId(), null, null));
        }
    }

    /**
     * The board grew or shrank by whole squares and now covers {@code map}'s new area; it used to start at {@code
     * (oldOriginX, oldOriginY)} and be {@code oldWidth} by {@code oldHeight}. Nothing on the board moved, so what the
     * PCs have seen and explored on the kept part is carried over to the new bitmaps; new squares start unexplored.
     * The fields of vision are not recalculated, so resizing the board never reveals anything new. {@code before} is
     * what the players saw, captured by the caller with {@link #lockedContext} before it modified the map.
     */
    public void onBoardResized(GameMap map, FogContext before, int oldOriginX, int oldOriginY, int oldWidth,
                             int oldHeight) {
        UUID id = map.getId();
        FogState state = states.lockByMapId(id).orElse(null);
        if (state == null) {
            onWorldSizeChanged(map, before);
            return;
        }
        int originX = map.getOriginX();
        int originY = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();
        FogGrid visible = FogGrid.fromBytes(oldOriginX, oldOriginY, oldWidth, oldHeight, state.getVisible())
                .movedTo(originX, originY, width, height);
        FogGrid explored = FogGrid.fromBytes(oldOriginX, oldOriginY, oldWidth, oldHeight, state.getExplored())
                .movedTo(originX, originY, width, height);
        state.setVisible(visible.toBytes());
        state.setExplored(explored.toBytes());
        state.setUpdatedAt(Instant.now());
        if (!map.isFogEnabled()) {
            events.publishEvent(new FogChanged(map.getSessionId(), id, null, null));
            return;
        }
        FogContext after = new FogContext(true, visible, explored, SeenWalls.fromBytes(state.getSeenWalls()),
                Base64.getEncoder().encodeToString(state.getSight()));
        publish(map, before, after, null, null);
    }

    // ---- the calculation ----

    /**
     * Calculates what the PCs see and have explored, stores it and tells everybody. An automatic recalculation
     * ({@code skipUnchanged}) whose result is what is stored already stores and sends nothing: the GM moving a wall
     * or door no PC can see, for one. {@code changesBefore} is how many changes the map had had before the caller read
     * it, for keeping the result in the cache (see {@link #invalidate}). The caller has taken the map's fog turn (see
     * {@link #lockedContext}) before it read {@code before}.
     */
    private void recalculate(GameMap map, FogContext before, long changesBefore, boolean skipUnchanged) {
        UUID id = map.getId();
        int originX = map.getOriginX();
        int originY = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();

        // Already in the map's fog turn; locking the row too keeps it so for whatever else writes it.
        FogState state = states.lockByMapId(id).orElse(null);
        FogGrid explored = state == null ? FogGrid.empty(originX, originY, width, height)
                : FogGrid.fromBytes(originX, originY, width, height, state.getExplored());
        FogGrid visible = FogGrid.empty(originX, originY, width, height);
        SeenWalls seenWalls = state == null ? SeenWalls.none() : SeenWalls.fromBytes(state.getSeenWalls());

        // The board is read once, for the calculation and for what the players gain or lose by it.
        // As committed, from the board caches: a recalculation changes no tokens, walls or objects (see
        // CampaignCache#committed), and every caller runs it after its own changes are committed, or makes none.
        UUID sessionId = map.getSessionId();
        Board board = new Board(wallCache.committedOnMap(sessionId, id), tokenCache.committedOnMap(sessionId, id),
                objectCache.committedOnMap(sessionId, id));
        seenWalls.retain(board.walls().stream().map(WallDto::id).collect(Collectors.toSet())); // forget deleted walls
        List<FogCalculator.Eye> eyes = board.tokens().stream()
                .filter(token -> token.type() == TokenType.PC && token.visionRadius() > 0)
                .map(token -> new FogCalculator.Eye(token.x(), token.y(), token.visionRadius()))
                .toList();
        byte[] sight = FogCalculator.see(board.walls(), board.objects(), eyes, visible, seenWalls);
        explored.or(visible);

        byte[] visibleBytes = visible.toBytes();
        byte[] exploredBytes = explored.toBytes();
        byte[] seenWallsBytes = seenWalls.toBytes();
        if (state == null) {
            states.save(new FogState(id, visibleBytes, exploredBytes, seenWallsBytes, sight));
        } else if (skipUnchanged && before.enabled() && Arrays.equals(state.getVisible(), visibleBytes)
                && Arrays.equals(state.getExplored(), exploredBytes)
                && Arrays.equals(state.getSeenWalls(), seenWallsBytes) && Arrays.equals(state.getSight(), sight)) {
            return;
        } else {
            state.setVisible(visibleBytes);
            state.setExplored(exploredBytes);
            state.setSeenWalls(seenWallsBytes);
            state.setSight(sight);
            state.setUpdatedAt(Instant.now());
        }

        FogContext after = new FogContext(true, visible, explored, seenWalls, Base64.getEncoder().encodeToString(sight));
        publish(map, before, after, board, new Fresh(after, map.isRevealed(), map.isStateTurnsGmOnly(), changesBefore));
    }

    /** A map's walls, tokens and objects, as a recalculation read them. */
    private record Board(List<WallDto> walls, List<TokenDto> tokens, List<MapObjectDto> objects) {
    }

    /**
     * What the players would know with one more PC at ({@code x}, {@code y}) seeing {@code radius} squares: what they
     * know now, with that PC's field of vision added to what they see and have explored. Nothing is saved or sent: the
     * GM's player view uses it to look from a spot without the players gaining anything. Unchanged when the map has no
     * fog of war.
     */
    @Transactional(readOnly = true)
    public FogContext previewContext(UUID sessionId, UUID mapId, double x, double y, int radius) {
        FogContext base = context(mapId);
        if (!base.enabled()) {
            return base;
        }
        FogGrid visible = base.visible().copy();
        FogGrid explored = base.explored().copy();
        SeenWalls seenWalls = SeenWalls.fromBytes(base.seenWalls().toBytes());
        byte[] added = FogCalculator.see(wallCache.onMap(sessionId, mapId), objectCache.onMap(sessionId, mapId),
                List.of(new FogCalculator.Eye(x, y, radius)), visible, seenWalls);
        explored.or(visible);
        // The sights are one record after another, so the preview's follow the players' own.
        byte[] known = Base64.getDecoder().decode(base.sight());
        byte[] sight = Arrays.copyOf(known, known.length + added.length);
        System.arraycopy(added, 0, sight, known.length, added.length);
        return new FogContext(true, visible, explored, seenWalls, Base64.getEncoder().encodeToString(sight));
    }

    /**
     * Sends the new fog to the GM, and to the players together with what they gain or lose by the change. {@code
     * board} is the board as just read, or null to read it; {@code fresh} is what a recalculation computed, for the
     * cache, or null.
     */
    private void publish(GameMap map, FogContext before, FogContext after, Board board, Fresh fresh) {
        UUID id = map.getId();
        FogDto dto = after.toDto();
        events.publishEvent(new FogChanged(map.getSessionId(), id, BoardEvent.fogUpdated(id, FogUpdate.stateOnly(dto)),
                BoardEvent.fogUpdated(id, diff(id, before, after, dto, map.isStateTurnsGmOnly(), board)), fresh));
    }

    /** Which tokens, drawings and walls the players gain or lose when going from one state to the other. */
    private FogUpdate diff(UUID mapId, FogContext before, FogContext after, FogDto dto, boolean hideStateTurns,
                           Board read) {
        // Without the recalculation's board, the change being sent may be in this transaction: read it from the database.
        Board board = read != null ? read : new Board(
                walls.findByMapIdOrderByCreatedAt(mapId).stream().map(WallDto::from).toList(),
                tokens.findByMapIdOrderByCreatedAt(mapId).stream().map(tokenCache::dto).toList(),
                objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).stream().map(MapObjectDto::from).toList());
        List<TokenDto> revealedTokens = new ArrayList<>();
        List<UUID> hiddenTokens = new ArrayList<>();
        for (TokenDto token : board.tokens()) {
            boolean was = before.tokenVisible(token.type(), token.revealed(), token.x(), token.y());
            boolean is = after.tokenVisible(token.type(), token.revealed(), token.x(), token.y());
            if (!was && is) {
                // Fog updates are only sent to players, who never see the character id.
                revealedTokens.add(token.redacted(hideStateTurns));
            } else if (was && !is) {
                hiddenTokens.add(token.id());
            }
        }
        List<StrokeDto> revealedStrokes = new ArrayList<>();
        List<UUID> hiddenStrokes = new ArrayList<>();
        for (Stroke stroke : strokes.findByMapIdOrderByCreatedAt(mapId)) {
            if (stroke.isPlayerDrawn() || !before.enabled() && !after.enabled()) {
                continue; // seen whatever the fog: nothing to tell, and no need to read its points
            }
            StrokeDto dtoStroke = StrokeDto.from(stroke);
            boolean was = before.strokeVisible(dtoStroke.playerDrawn(), dtoStroke.points());
            boolean is = after.strokeVisible(dtoStroke.playerDrawn(), dtoStroke.points());
            if (!was && is) {
                revealedStrokes.add(dtoStroke);
            } else if (was && !is) {
                hiddenStrokes.add(stroke.getId());
            }
        }
        // A wall can also change its look without appearing or disappearing: a found secret door stops being shown
        // as a plain wall once its centre is explored.
        List<WallDto> revealedWalls = new ArrayList<>();
        List<UUID> hiddenWalls = new ArrayList<>();
        for (WallDto full : board.walls()) {
            WallDto was = before.playerView(full);
            WallDto is = after.playerView(full);
            if (is != null && !is.equals(was)) {
                revealedWalls.add(is);
            } else if (was != null && is == null) {
                hiddenWalls.add(full.id());
            }
        }
        List<MapObjectDto> revealedObjects = new ArrayList<>();
        List<UUID> hiddenObjects = new ArrayList<>();
        for (MapObjectDto dtoObject : board.objects()) {
            boolean was = before.objectVisible(dtoObject);
            boolean is = after.objectVisible(dtoObject);
            if (!was && is) {
                revealedObjects.add(dtoObject);
            } else if (was && !is) {
                hiddenObjects.add(dtoObject.id());
            }
        }
        return new FogUpdate(dto, revealedTokens, hiddenTokens, revealedStrokes, hiddenStrokes, revealedWalls,
                hiddenWalls, revealedObjects, hiddenObjects);
    }

    private FogContext load(GameMap map) {
        if (!map.isFogEnabled()) {
            return FogContext.disabled();
        }
        int x = map.getOriginX();
        int y = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();
        return states.findById(map.getId())
                .map(state -> new FogContext(true, FogGrid.fromBytes(x, y, width, height, state.getVisible()),
                        FogGrid.fromBytes(x, y, width, height, state.getExplored()),
                        SeenWalls.fromBytes(state.getSeenWalls()), Base64.getEncoder().encodeToString(state.getSight())))
                .orElseGet(() -> new FogContext(true, FogGrid.empty(x, y, width, height),
                        FogGrid.empty(x, y, width, height), SeenWalls.none(), ""));
    }
}
