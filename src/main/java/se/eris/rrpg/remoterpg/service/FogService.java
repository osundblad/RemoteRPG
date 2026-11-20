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
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.fog.Sights;
import se.eris.rrpg.remoterpg.fog.Visibility;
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
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.Optional;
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

    /** Size of a board square in pixels; vision radii are given in squares. */
    public static final int GRID = FogContext.SQUARE;

    private final GameMapRepository maps;
    private final FogStateRepository states;
    private final WallRepository walls;
    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final MapObjectRepository objects;
    private final ApplicationEventPublisher events;

    /** What players currently know, per map. Rebuilt from the database after every committed change. */
    private final ConcurrentMap<UUID, Known> cache = new ConcurrentHashMap<>();
    /** What players know of a map that does not exist: nothing. */
    private static final Known UNKNOWN = new Known(false, FogContext.disabled(), true);
    /**
     * How many committed changes each map has had: what was loaded while a change committed may be from before it, and
     * must not stay in the cache.
     */
    private final ConcurrentMap<UUID, Long> changes = new ConcurrentHashMap<>();

    /**
     * Whether the players know about a map, the fog state they see on it, and whether the turns left on states are
     * kept from them.
     */
    private record Known(boolean revealed, FogContext fog, boolean stateTurnsHidden) {
    }

    private static final Logger LOG = LoggerFactory.getLogger(FogService.class);

    /** The automatic recalculations, one map at a time and merged (see {@link #autoRecalculate}). */
    private final CoalescingRunner<UUID> recalculations;

    public FogService(GameMapRepository maps, FogStateRepository states, WallRepository walls,
                      TokenRepository tokens, StrokeRepository strokes, MapObjectRepository objects,
                      ApplicationEventPublisher events, PlatformTransactionManager transactions,
                      @Qualifier("fogExecutor") Executor fogExecutor) {
        this.maps = maps;
        this.states = states;
        this.walls = walls;
        this.tokens = tokens;
        this.strokes = strokes;
        this.objects = objects;
        this.events = events;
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

    /** The committed fog state of a map as the players see it. */
    @Transactional(readOnly = true)
    public FogContext context(UUID mapId) {
        return known(mapId).fog();
    }

    /** Whether the players currently know about the map. Unknown maps count as hidden. */
    @Transactional(readOnly = true)
    public boolean isRevealed(UUID mapId) {
        return known(mapId).revealed();
    }

    /** Whether the players are not told how many turns the states on the map's PCs and NPCs have left. */
    @Transactional(readOnly = true)
    public boolean stateTurnsHidden(UUID mapId) {
        return known(mapId).stateTurnsHidden();
    }

    private Known known(UUID mapId) {
        Known cached = cache.get(mapId);
        if (cached != null) {
            return cached;
        }
        long before = changes.getOrDefault(mapId, 0L);
        Optional<GameMap> map = maps.findById(mapId);
        if (map.isEmpty()) {
            // Not kept: map ids come from clients too, and any number of made-up ones would fill the cache.
            return UNKNOWN;
        }
        Known loaded = new Known(map.get().isRevealed(), load(map.get()), map.get().isStateTurnsGmOnly());
        cache.put(mapId, loaded);
        // A change committed while loading may have been read or not: it is not kept then (the next caller loads
        // again). A change is counted before its entry is removed, so either it is seen here or it removes this one.
        if (changes.getOrDefault(mapId, 0L) != before) {
            cache.remove(mapId, loaded);
        }
        return loaded;
    }

    @Order(1)
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void invalidate(FogChanged changed) {
        forget(changed.mapId());
    }

    /** Counts a committed change of the map, then drops what the cache knows of it (see {@link #known}). */
    private void forget(UUID mapId) {
        changes.merge(mapId, 1L, Long::sum);
        cache.remove(mapId);
    }

    /** Tells the cache that something about a map (its name, visibility, existence) changed. */
    public void mapChanged(GameMap map) {
        events.publishEvent(new FogChanged(map.getSessionId(), map.getId(), null, null));
    }

    /** Drops cached map visibility after a whole campaign is deleted. */
    public void removeMaps(List<UUID> mapIds) {
        mapIds.forEach(this::forget);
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
        maps.findById(mapId)
                .filter(map -> map.isFogEnabled() && map.isAutoRecalculateFog())
                .ifPresent(map -> recalculate(map, context(mapId)));
    }

    /** The GM's "recalculate" button. */
    public void recalculateNow(UUID mapId) {
        GameMap map = maps.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
        if (!map.isFogEnabled()) {
            throw Errors.badRequest("Fog of war is not enabled");
        }
        recalculate(map, context(mapId));
    }

    /**
     * The GM's "reset exploration" button: forgets everything the players have ever seen. With automatic
     * recalculation the fog starts over from what the PCs can see right now; without it the players see nothing
     * until the GM recalculates. Drops the stored bitmaps, then broadcasts the loss of what is no longer visible.
     */
    public void resetExploration(UUID mapId) {
        GameMap map = maps.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
        if (!map.isFogEnabled()) {
            throw Errors.badRequest("Fog of war is not enabled");
        }
        FogContext before = context(mapId);
        states.findById(mapId).ifPresent(states::delete);
        states.flush();
        if (map.isAutoRecalculateFog()) {
            recalculate(map, before);
        } else {
            publish(map, before, load(map));
        }
    }

    /**
     * Reacts to changed fog rules. {@code before} is what the players saw before the change, captured by the caller
     * before it modified the map.
     */
    public void onSettingsChanged(GameMap map, FogContext before, boolean wasFog, boolean wasAuto) {
        UUID sessionId = map.getSessionId();
        UUID id = map.getId();
        boolean fog = map.isFogEnabled();
        if (fog && (!wasFog || (map.isAutoRecalculateFog() && !wasAuto))) {
            recalculate(map, before);
        } else if (!fog && wasFog) {
            // Everything is revealed again.
            FogUpdate update = diff(id, before, FogContext.disabled(), null, map.isStateTurnsGmOnly());
            events.publishEvent(new FogChanged(sessionId, id, BoardEvent.fogUpdated(id, FogUpdate.stateOnly(null)),
                    BoardEvent.fogUpdated(id, update)));
        } else {
            events.publishEvent(new FogChanged(sessionId, id, null, null));
        }
    }

    /** A new board size makes the old bitmaps meaningless: forget them and start over. */
    public void onWorldSizeChanged(GameMap map, FogContext before) {
        states.findById(map.getId()).ifPresent(states::delete);
        states.flush();
        if (map.isFogEnabled()) {
            recalculate(map, before);
        } else {
            events.publishEvent(new FogChanged(map.getSessionId(), map.getId(), null, null));
        }
    }

    /**
     * The board grew or shrank by whole squares and now covers {@code map}'s new area; it used to start at {@code
     * (oldOriginX, oldOriginY)} and be {@code oldWidth} by {@code oldHeight}. Nothing on the board moved, so what the
     * PCs have seen and explored on the kept part is carried over to the new bitmaps; new squares start unexplored.
     * The fields of vision are not recalculated, so resizing the board never reveals anything new.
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
        publish(map, before, after);
    }

    // ---- the calculation ----

    private void recalculate(GameMap map, FogContext before) {
        UUID id = map.getId();
        int originX = map.getOriginX();
        int originY = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();

        // Lock the row so two simultaneous recalculations cannot overwrite each other's explored cells.
        FogState state = states.lockByMapId(id).orElse(null);
        FogGrid explored = state == null ? FogGrid.empty(originX, originY, width, height)
                : FogGrid.fromBytes(originX, originY, width, height, state.getExplored());
        FogGrid visible = FogGrid.empty(originX, originY, width, height);
        SeenWalls seenWalls = state == null ? SeenWalls.none() : SeenWalls.fromBytes(state.getSeenWalls());

        List<Wall> all = walls.findByMapIdOrderByCreatedAt(id);
        seenWalls.retain(all.stream().map(Wall::getId).collect(Collectors.toSet())); // forget deleted walls
        Scene scene = scene(all, objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(id));
        Set<Integer> seenObjects = new LinkedHashSet<>();
        List<Sights.View> views = new ArrayList<>();
        for (Token token : tokens.findByMapIdOrderByCreatedAt(id)) {
            if (token.getType() == TokenType.PC && token.getVisionRadius() > 0) {
                look(scene, token.getX(), token.getY(), (double) token.getVisionRadius() * GRID, visible, seenWalls,
                        seenObjects, views);
            }
        }
        seeObjects(scene, seenObjects, visible, views);
        explored.or(visible);
        byte[] sight = Sights.encode(views);

        if (state == null) {
            states.save(new FogState(id, visible.toBytes(), explored.toBytes(), seenWalls.toBytes(), sight));
        } else {
            state.setVisible(visible.toBytes());
            state.setExplored(explored.toBytes());
            state.setSeenWalls(seenWalls.toBytes());
            state.setSight(sight);
            state.setUpdatedAt(Instant.now());
        }

        FogContext after = new FogContext(true, visible, explored, seenWalls, Base64.getEncoder().encodeToString(sight));
        publish(map, before, after);
    }

    /**
     * What the players would know with one more PC at ({@code x}, {@code y}) seeing {@code radius} squares: what they
     * know now, with that PC's field of vision added to what they see and have explored. Nothing is saved or sent: the
     * GM's player view uses it to look from a spot without the players gaining anything. Unchanged when the map has no
     * fog of war.
     */
    @Transactional(readOnly = true)
    public FogContext previewContext(UUID mapId, double x, double y, int radius) {
        FogContext base = context(mapId);
        if (!base.enabled()) {
            return base;
        }
        FogGrid visible = base.visible().copy();
        FogGrid explored = base.explored().copy();
        SeenWalls seenWalls = SeenWalls.fromBytes(base.seenWalls().toBytes());
        Scene scene = scene(walls.findByMapIdOrderByCreatedAt(mapId),
                objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId));
        Set<Integer> seenObjects = new LinkedHashSet<>();
        List<Sights.View> views = new ArrayList<>();
        look(scene, x, y, (double) radius * GRID, visible, seenWalls, seenObjects, views);
        seeObjects(scene, seenObjects, visible, views);
        explored.or(visible);
        // The sights are one record after another, so the preview's follow the players' own.
        byte[] known = Base64.getDecoder().decode(base.sight());
        byte[] added = Sights.encode(views);
        byte[] sight = Arrays.copyOf(known, known.length + added.length);
        System.arraycopy(added, 0, sight, known.length, added.length);
        return new FogContext(true, visible, explored, seenWalls, Base64.getEncoder().encodeToString(sight));
    }

    /** The walls and objects that block or limit the PCs' view, as the calculation needs them. */
    private record Scene(List<Wall> blocking, List<Segment> wallSegments, List<double[]> outlines,
                         List<Visibility.Darkness> darkness) {
    }

    private static Scene scene(List<Wall> all, List<MapObject> mapObjects) {
        List<Wall> blocking = all.stream().filter(Wall::blocksVision).toList();
        List<Segment> wallSegments = blocking.stream().map(Wall::segment).toList();
        // Darkness hides itself as well as what lies behind it, so it never counts as an ordinary blocking object.
        List<double[]> outlines = mapObjects.stream()
                .filter(o -> o.isBlocksVision() && !o.isDarkness()).map(o -> o.outline(GRID)).toList();
        List<Visibility.Darkness> darkness = mapObjects.stream().filter(MapObject::isDarkness)
                .map(o -> new Visibility.Darkness(o.outline(GRID), (double) o.getVisionLimit() * GRID)).toList();
        return new Scene(blocking, wallSegments, outlines, darkness);
    }

    /**
     * What a PC at ({@code x}, {@code y}) seeing {@code radius} pixels sees: added to {@code visible}, the walls it
     * looks at marked in {@code seenWalls}, the blocking objects it sees a side of added to {@code seenObjects}, and
     * its field of vision to {@code views}.
     */
    private static void look(Scene scene, double x, double y, double radius, FogGrid visible, SeenWalls seenWalls,
                             Set<Integer> seenObjects, List<Sights.View> views) {
        // A PC standing on a blocking object looks out over it.
        List<Segment> blockers = new ArrayList<>(scene.wallSegments());
        List<Integer> blockerObjects = new ArrayList<>();
        for (int i = 0; i < scene.outlines().size(); i++) {
            double[] outline = scene.outlines().get(i);
            if (!Visibility.contains(outline, x, y)) {
                int corners = outline.length / 2;
                for (int corner = 0; corner < corners; corner++) {
                    int next = (corner + 1) % corners;
                    blockers.add(new Segment(outline[2 * corner], outline[2 * corner + 1], outline[2 * next],
                            outline[2 * next + 1]));
                    blockerObjects.add(i);
                }
            }
        }
        // A line of sight reaches only as far into darkness as its vision limit, also from inside it.
        Visibility.Sight sight = Visibility.sight(x, y, radius, blockers, scene.darkness());
        visible.addPolygon(sight.polygon(), x, y, radius);
        List<Wall> blocking = scene.blocking();
        for (Visibility.Glimpse glimpse : sight.glimpses()) {
            if (glimpse.wall() < blocking.size()) {
                Wall wall = blocking.get(glimpse.wall());
                seenWalls.mark(wall.getId(), wall.length(), glimpse.from(), glimpse.to());
            } else {
                seenObjects.add(blockerObjects.get(glimpse.wall() - blocking.size()));
            }
        }
        views.add(new Sights.View(x, y, radius, sight.polygon()));
    }

    /** A blocking object hides what lies behind it, not itself: once a PC sees one of its sides, all of it is in view. */
    private static void seeObjects(Scene scene, Set<Integer> seenObjects, FogGrid visible, List<Sights.View> views) {
        for (int i : seenObjects) {
            double[] outline = scene.outlines().get(i);
            int corners = outline.length / 2;
            double cx = 0;
            double cy = 0;
            for (int corner = 0; corner < corners; corner++) {
                cx += outline[2 * corner] / corners;
                cy += outline[2 * corner + 1] / corners;
            }
            double reach = 0;
            for (int corner = 0; corner < corners; corner++) {
                reach = Math.max(reach, Math.hypot(outline[2 * corner] - cx, outline[2 * corner + 1] - cy));
            }
            visible.addPolygon(outline, cx, cy, reach);
            views.add(new Sights.View(cx, cy, reach, outline));
        }
    }

    /** Sends the new fog to the GM, and to the players together with what they gain or lose by the change. */
    private void publish(GameMap map, FogContext before, FogContext after) {
        UUID id = map.getId();
        FogDto dto = after.toDto();
        events.publishEvent(new FogChanged(map.getSessionId(), id, BoardEvent.fogUpdated(id, FogUpdate.stateOnly(dto)),
                BoardEvent.fogUpdated(id, diff(id, before, after, dto, map.isStateTurnsGmOnly()))));
    }

    /** Which tokens, drawings and walls the players gain or lose when going from one state to the other. */
    private FogUpdate diff(UUID mapId, FogContext before, FogContext after, FogDto dto, boolean hideStateTurns) {
        List<TokenDto> revealedTokens = new ArrayList<>();
        List<UUID> hiddenTokens = new ArrayList<>();
        for (Token token : tokens.findByMapIdOrderByCreatedAt(mapId)) {
            boolean was = before.tokenVisible(token.getType(), token.isRevealed(), token.getX(), token.getY());
            boolean is = after.tokenVisible(token.getType(), token.isRevealed(), token.getX(), token.getY());
            if (!was && is) {
                // Fog updates are only sent to players, who never see the character id.
                revealedTokens.add(TokenDto.from(token).redacted(hideStateTurns));
            } else if (was && !is) {
                hiddenTokens.add(token.getId());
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
        for (Wall wall : walls.findByMapIdOrderByCreatedAt(mapId)) {
            WallDto full = WallDto.from(wall);
            WallDto was = before.playerView(full);
            WallDto is = after.playerView(full);
            if (is != null && !is.equals(was)) {
                revealedWalls.add(is);
            } else if (was != null && is == null) {
                hiddenWalls.add(wall.getId());
            }
        }
        List<MapObjectDto> revealedObjects = new ArrayList<>();
        List<UUID> hiddenObjects = new ArrayList<>();
        for (MapObject object : objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId)) {
            MapObjectDto dtoObject = MapObjectDto.from(object);
            boolean was = before.objectVisible(dtoObject);
            boolean is = after.objectVisible(dtoObject);
            if (!was && is) {
                revealedObjects.add(dtoObject);
            } else if (was && !is) {
                hiddenObjects.add(object.getId());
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
