package se.eris.rrpg.remoterpg.service;

import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenSize;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.Box;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.fog.Lamp;
import se.eris.rrpg.remoterpg.fog.SeenWalls;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.Rows.FogStateRow;
import se.eris.rrpg.remoterpg.store.Rows.StrokeRow;
import se.eris.rrpg.remoterpg.store.Stored;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.concurrent.locks.LockSupport;
import java.util.function.BiPredicate;
import java.util.function.Function;
import java.util.function.UnaryOperator;
import java.util.stream.Collectors;

/**
 * Fog of war: calculates what the PCs see right now (field of vision) and what they have ever seen (explored),
 * and tells the players only what follows from that.
 *
 * <p>The game master decides how often this runs: manually with the recalculate button, or automatically
 * whenever PCs, vision or walls change. Because moving a PC alone never reveals anything while automatic
 * recalculation is off, players cannot uncover the map by wandering around.
 */
@Slf4j
@Service
@Transactional
public class FogService {

    private final GameMapRepository maps;
    private final FogStateRepository states;
    private final ApplicationEventPublisher events;
    private final PlayState state;

    /** What players know of a map that does not exist: nothing. */
    private static final Known UNKNOWN = new Known(false, FogContext.disabled(), true, true, null);
    /** What the fog's readers read of a campaign: its maps and their fog states. */
    private static final Set<Kind<?>> FOG = Set.of(Kinds.GAME_MAP, Kinds.FOG_STATE);
    /** The things on a map that explored land shows the players, in the order {@link #shownOnExploredLand} reads. */
    private static final List<Kind<?>> SHOWN_ON_EXPLORED_LAND = List.of(Kinds.WALL, Kinds.MAP_OBJECT, Kinds.STROKE,
            Kinds.MAP_FLOOR);

    /**
     * Whether the players know about a map, the fog state they see on it, whether the turns left on states are kept
     * from them, whether the campaign's in-game time is, and the fight on it (null: none), only to be read.
     */
    private record Known(boolean revealed, FogContext fog, boolean stateTurnsHidden, boolean timeHidden,
                         @Nullable Combat combat) {
    }

    /** What players know of a map, kept with each committed state of its campaign. */
    private record KnownView(UUID mapId) {
    }

    /**
     * The bitmaps of a map's fog state, as they are when a change of it takes the campaign's turn; also as kept for
     * the undo of a picture change (see {@link #kept}).
     */
    record Bitmaps(byte[] visible, byte[] explored, byte @Nullable [] dim, byte[] seenWalls) {

        /** Whether every bitmap holds what the other's does. */
        boolean sameAs(Bitmaps other) {
            return Arrays.equals(visible, other.visible) && Arrays.equals(explored, other.explored)
                    && Arrays.equals(dim, other.dim) && Arrays.equals(seenWalls, other.seenWalls);
        }

        /** About how much memory the bitmaps take, in bytes. */
        long size() {
            return length(visible) + length(explored) + length(dim) + length(seenWalls);
        }

        private static long length(byte @Nullable [] bitmap) {
            return bitmap == null ? 0 : bitmap.length;
        }

        /** A copy, so that what is kept stays as it is whatever happens to the fog state it came from. */
        @NonNull Bitmaps copy() {
            return new Bitmaps(clone(visible), clone(explored), clone(dim), clone(seenWalls));
        }

        private static byte @Nullable [] clone(byte @Nullable [] bitmap) {
            return bitmap == null ? null : bitmap.clone();
        }
    }

    /** What the players gain of one kind of thing on a map, as it is sent to them, and the ids of what they lose. */
    record Change<T>(List<T> revealed, List<UUID> hidden) {
    }

    /** The automatic recalculations, one map at a time and merged (see {@link #autoRecalculate}). */
    private final CoalescingRunner<UUID> recalculations;
    /**
     * How long one recalculation explores along the ways PCs went, in the campaign's turn, before it leaves the rest
     * unexplored: many times what a party's ways take, but on a dark map with very many walls and lights.
     */
    private static final Duration MOST_EXPLORING = Duration.ofMillis(200);
    /**
     * How long what is in view on a heavy map (see {@link FogThreads}) is worked out, for a recalculation or for a look
     * from a spot for the GM, before the rest is left unseen.
     */
    private static final Duration MOST_SEEING = Duration.ofSeconds(2);
    /** {@link #MOST_SEEING}. */
    private final Duration mostSeeing;
    /**
     * How many more times in a row what is in view on a map is worked out when {@link #MOST_SEEING} was not enough. What
     * was worked out is kept with the walls, so that each time comes further.
     */
    static final int MOST_AGAIN = 3;
    /** How long a planned stop waits for the recalculations under way. */
    private static final Duration LONGEST_STOP = Duration.ofSeconds(8);
    /** {@link #LONGEST_STOP}. */
    private final Duration longestStop;
    /** How many times the time was not enough for a map, since it last was; no more than one past the most there are. */
    private final Map<UUID, Integer> cutShort = new ConcurrentHashMap<>();
    /** The ways PCs went that the next automatic recalculation explores along, by map (see {@link #exploreAlong}). */
    private final PassedWays passed = new PassedWays();
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final BoardCaches caches;
    private final LightChanges lights;
    private final UndoStash undo;
    private final FogThreads threads;
    private final TransactionTemplate inTransaction;

    /*
     * The runner is handed this service's method before the constructor ends, but calls it only once a run is asked
     * for, which no one can do before the service is made: the "this" escape javac warns of does no harm.
     */
    @Autowired
    @SuppressWarnings("this-escape")
    public FogService(GameMapRepository maps, FogStateRepository states, ApplicationEventPublisher events,
                      PlatformTransactionManager transactions, FogThreads threads, BoardCaches caches,
                      PlayState state, LightChanges lights, UndoStash undo) {
        this(maps, states, events, transactions, threads, caches, state, lights, undo, MOST_SEEING, LONGEST_STOP);
    }

    /** {@code mostSeeing} and {@code longestStop}: how long a heavy map is worked out, and a stop waits. */
    @SuppressWarnings("this-escape")
    FogService(GameMapRepository maps, FogStateRepository states, ApplicationEventPublisher events,
               PlatformTransactionManager transactions, FogThreads threads, BoardCaches caches, PlayState state,
               LightChanges lights, UndoStash undo, Duration mostSeeing, Duration longestStop) {
        this.mostSeeing = mostSeeing;
        this.longestStop = longestStop;
        this.threads = threads;
        this.lights = lights;
        this.undo = undo;
        this.tokenCache = caches.tokens();
        this.caches = caches;
        this.maps = maps;
        this.states = states;
        this.events = events;
        this.state = state;
        this.inTransaction = new TransactionTemplate(transactions);
        this.inTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.recalculations = new CoalescingRunner<>(threads.runs(), this::recalculateInBackground);
    }

    /**
     * The committed fog state of a map as the players see it. From memory (see {@link PlayState}), worked out once per
     * committed state of the campaign: every relayed move filtered for the players costs no connection.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public FogContext context(UUID mapId) {
        return known(mapId).fog();
    }

    /**
     * What the players know of a wall of the map now (see {@link FogContext#playerView}): a hidden secret door looks
     * like the wall it lies in.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public WallDto playerView(UUID mapId, WallDto wall) {
        UUID sessionId = state.campaignOf(Kinds.GAME_MAP, mapId);
        List<WallDto> walls = sessionId == null ? List.of() : caches.walls().onMap(sessionId, mapId);
        return context(mapId).playerView(wall, walls);
    }

    /** An object the players see on the map, as they get it (see {@link MapObjectDto#forPlayers}). */
    @Transactional(propagation = Propagation.SUPPORTS)
    public MapObjectDto playerView(UUID mapId, MapObjectDto object) {
        UUID sessionId = object.stairs() == null ? null : state.campaignOf(Kinds.GAME_MAP, mapId);
        return object.forPlayers(sessionId == null ? List.of() : caches.objects().onMap(sessionId, mapId));
    }

    /**
     * The events of walls of the map about to be deleted, in the same order, each saying whether the players know the
     * wall: worked out while all of them are there, for a hidden secret door looks like the wall it lies in.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public @NonNull List<BoardEvent> wallsRemoved(UUID mapId, Collection<Wall> walls) {
        return walls.stream().map(wall -> BoardEvent.wallRemoved(mapId, wall.getId(),
                playerView(mapId, WallDto.from(wall)) != null)).toList();
    }

    /**
     * The tokens the players see on the map with a state that counts on the turns of one of these entries of its fight,
     * as they get them now (see {@link #playerView(UUID, TokenDto)}); none when the turns left are the GM's.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public @NonNull List<TokenDto> countingOn(UUID mapId, Set<UUID> entries) {
        Known known = known(mapId);
        if (entries.isEmpty() || !known.revealed() || known.stateTurnsHidden()) {
            return List.of();
        }
        return tokenCache.committedOnMap(state.campaignOf(Kinds.GAME_MAP, mapId), mapId).stream()
                .filter(t -> t.states().stream().anyMatch(s -> s.turnOf() != null && entries.contains(s.turnOf())))
                .filter(t -> known.fog().tokenVisible(t.type(), t.revealed(), t.x(), t.y(), t.size()))
                .map(t -> playerView(mapId, t)).toList();
    }

    /** Whether the players currently know about the map. Unknown maps count as hidden. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean isRevealed(UUID mapId) {
        return known(mapId).revealed();
    }

    /** Whether the map is one of the campaign's that its players currently know about. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean isRevealedIn(UUID sessionId, UUID mapId) {
        return sessionId.equals(state.campaignOf(Kinds.GAME_MAP, mapId)) && isRevealed(mapId);
    }

    /**
     * Takes the map's campaign's turn for the rest of the transaction (see {@code CampaignStore}), then gives what the
     * players know of its fog now. Every change of the fog takes the turn before it reads what the players knew: two
     * at once (the GM's and an automatic one, say) then follow one another, and the second tells the players what
     * changed since the first, rather than since before either.
     */
    public FogContext lockedContext(UUID mapId) {
        CampaignRows rows = state.current(state.campaignOf(Kinds.GAME_MAP, mapId), FOG);
        Stored map = rows == null ? null : rows.get(Kinds.GAME_MAP, mapId);
        if (map == null) {
            return FogContext.disabled();
        }
        return fogOf(Kinds.GAME_MAP.toEntity().apply(map), rows.get(Kinds.FOG_STATE, mapId));
    }

    /** Whether the players are not told how many turns the states on the map's PCs and NPCs have left. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean stateTurnsHidden(UUID mapId) {
        return known(mapId).stateTurnsHidden();
    }

    /** A token the players see on the map, without what the GM keeps from them (see {@link TokenDto#redacted}). */
    @Transactional(propagation = Propagation.SUPPORTS)
    public TokenDto playerView(UUID mapId, TokenDto token) {
        Known known = known(mapId);
        return token.redacted(known.stateTurnsHidden(), known.timeHidden(), entry -> CombatDto.playersKnow(known.combat(), entry,
                tokenCache.committedOnMap(state.campaignOf(Kinds.GAME_MAP, mapId), mapId), known.fog()));
    }

    /** Whether the players know of the PC/NPC: on a map shown to them, a PC, or an NPC revealed and in sight. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean playersKnow(GameMap map, Token token) {
        return map.isRevealed() && playersKnowOnceShown(map, token);
    }

    /** Whether the players know of the PC/NPC when the map is shown to them, as it may not be now. */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean playersKnowOnceShown(GameMap map, Token token) {
        return token.getType() == TokenType.PC || context(map.getId()).tokenVisible(
                token.getType(), token.isRevealed(), token.getX(), token.getY(), token.getSize());
    }

    /**
     * Whether the players know of the entry of the fight on the map: on a map shown to them, a free entry that is not
     * hidden, or one with a PC/NPC they know of, among the map's tokens {@code onMap}.
     */
    @Transactional(propagation = Propagation.SUPPORTS)
    public boolean playersKnow(GameMap map, CombatEntry entry, Collection<Token> onMap) {
        return map.isRevealed() && (entry.isFree() ? !entry.isHidden() : onMap.stream()
                .anyMatch(t -> entry.getTokens().contains(t.getId()) && playersKnow(map, t)));
    }

    /** What the players know of a map as committed; ids that are no map's (they come from clients too) know nothing. */
    private Known known(UUID mapId) {
        CampaignRows rows = state.committed(state.campaignOf(Kinds.GAME_MAP, mapId));
        Stored stored = rows == null ? null : rows.get(Kinds.GAME_MAP, mapId);
        if (stored == null) {
            return UNKNOWN;
        }
        return rows.view(new KnownView(mapId), () -> {
            GameMap map = Kinds.GAME_MAP.toEntity().apply(stored);
            return new Known(map.isRevealed(), fogOf(map, rows.get(Kinds.FOG_STATE, mapId)), map.isStateTurnsGmOnly(),
                    timeHidden(rows, map.getSessionId()), map.getCombat());
        });
    }

    /** Whether the campaign's in-game time is kept from its players, as committed. */
    private static boolean timeHidden(@Nullable CampaignRows rows, UUID sessionId) {
        Stored campaign = rows == null ? null : rows.get(Kinds.GAME_SESSION, sessionId);
        return campaign == null || !Kinds.GAME_SESSION.toEntity().apply(campaign).getTime().playersSee();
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
        GameMap map = maps.findById(mapId).orElse(null);
        if (map == null) {
            return;
        }
        if (map.isDark()) {
            lights.changed(mapId);
        }
        if (!map.isFogEnabled() || !map.isAutoRecalculateFog()) {
            return;
        }
        state.afterCommit(() -> recalculations.request(mapId));
    }

    /**
     * Whether what the token sees on its way is explored when it is moved: a PC that sees, on a map whose fog follows
     * the PCs by itself, where the GM has ways explored.
     */
    boolean exploresAlong(GameMap map, Token token) {
        return map.isFogEnabled() && map.isAutoRecalculateFog() && map.isExploreAlongWay()
                && token.getType() == TokenType.PC && token.getVisionRadius() > 0;
    }

    /**
     * The PC, put down where {@code token} says, went by the spots of {@code way}, none of its legs through a wall:
     * what it saw from along them is explored by the automatic recalculation that follows (see
     * {@link #autoRecalculate}), though not in view. Each way counts, also when the recalculations of several moves are
     * merged, up to what the participant who moved it may have explored (see {@link PassedWays#BURST}). Nothing where
     * ways are not explored (see {@link #exploresAlong}) or the way is only where it landed.
     */
    void exploreAlong(GameMap map, UUID participantId, Token token, List<BoardPoint> way) {
        if (way.size() < 2 || !exploresAlong(map, token)) {
            return;
        }
        UUID mapId = map.getId();
        TokenDto dto = tokenCache.dto(token);
        state.afterCommit(() -> passed.add(mapId, participantId, dto, way));
    }

    /**
     * Forgets what the PCs have seen of these walls of the map: walls the GM has moved (or that moved with their
     * object), for what was seen of a wall was seen where it lay, so it is not known where it lies now until a PC looks
     * at it there; and walls just added with an id of the client's, which a deleted wall may have had. In the caller's
     * transaction, before the players are told of the change.
     */
    public void forgetSeenWalls(UUID mapId, Collection<UUID> wallIds) {
        if (wallIds.isEmpty()) {
            return;
        }
        states.findById(mapId).ifPresent(fog -> {
            SeenWalls seen = SeenWalls.fromBytes(fog.getSeenWalls());
            if (seen.forget(wallIds)) {
                fog.setSeenWalls(seen.toBytes());
                fog.setUpdatedAt(Instant.now());
            }
        });
    }

    /** Whether no automatic recalculation is waiting or under way: everything asked for so far is done. */
    public boolean recalculationsDone() {
        return recalculations.idle();
    }

    /** An automatic recalculation, in the campaign's turn and a transaction of its own; what it throws ends only it. */
    private void recalculateInBackground(UUID mapId) {
        try {
            UUID sessionId = state.campaignOf(Kinds.GAME_MAP, mapId);
            if (sessionId == null) {
                passed.take(mapId); // the map is gone
                cutShort.remove(mapId);
            } else {
                threads.inTurn(sessionId, isHeavy -> Boolean.TRUE.equals(
                        inTransaction.execute(_ -> recalculateIfAutomatic(mapId, isHeavy))));
            }
        } catch (RuntimeException e) {
            log.warn("Recalculating the fog of war of map {} failed", mapId, e);
        }
    }

    /**
     * The automatic recalculation itself; the settings may have changed meanwhile. False, with nothing done, when the
     * map is heavy and {@code isHeavy} says that it has no place for one (see {@link FogThreads.Run}).
     */
    private boolean recalculateIfAutomatic(UUID mapId, boolean isHeavy) {
        FogContext before = lockedContext(mapId);
        GameMap map = maps.findById(mapId).filter(m -> m.isFogEnabled() && m.isAutoRecalculateFog()).orElse(null);
        if (map == null) {
            passed.take(mapId); // they are not to be explored any more
            cutShort.remove(mapId);
            return true;
        }
        Scene scene = scene(map);
        if (scene.heavy() && !isHeavy) {
            return false;
        }
        FogThreads.Result<Seen> seen = threads.calculate(isHeavy,
                () -> see(map, scene, isHeavy ? mostSeeing : threads.mostOrdinary()));
        if (!seen.whole() && !isHeavy) {
            return false;
        }
        // Taken in the campaign's turn, also when ways are not explored any more: then they are forgotten.
        List<PassedWays.Way> passedNow = passed.take(mapId);
        List<PassedWays.Way> ways = map.isExploreAlongWay() ? passedNow : List.of();
        if (!ways.isEmpty()) {
            explore(map, scene, seen.value(), ways, isHeavy);
        }
        keep(map, before, scene, seen.value(), true);
        againIfCutShort(mapId, seen.whole());
        return true;
    }

    /** Forgets what is kept of the maps for their recalculations: they are gone, deleted or with their campaign. */
    void forget(Collection<UUID> mapIds) {
        mapIds.forEach(mapId -> {
            cutShort.remove(mapId);
            passed.take(mapId);
        });
    }

    /** Of how many maps it is kept that the time was not enough, for tests. */
    int cutShort() {
        return cutShort.size();
    }

    /**
     * Has a map that the time was not enough for worked out again by itself, if the GM has it so. A few times in all
     * until the time is enough: on a map it never is, each move would otherwise cost as many.
     */
    private void againIfCutShort(UUID mapId, boolean whole) {
        if (whole) {
            cutShort.remove(mapId);
            return;
        }
        int times = cutShort.merge(mapId, 1, (before, _) -> Math.min(before + 1, MOST_AGAIN + 2));
        if (times <= MOST_AGAIN) {
            autoRecalculate(mapId);
        } else if (times == MOST_AGAIN + 1) {
            log.info("What is in view on map {} takes too long to work out; the rest is left unseen", mapId);
        }
    }

    /** Waits for the recalculations under way as the server stops, and says which maps' fog was not worked out. */
    @PreDestroy
    void stop() {
        long until = System.nanoTime() + longestStop.toNanos();
        while (!recalculations.idle() && System.nanoTime() < until) {
            LockSupport.parkNanos(Duration.ofMillis(20).toNanos());
        }
        Set<UUID> left = recalculations.unfinished();
        if (!left.isEmpty()) {
            log.warn("The server stops before the fog of war of these maps is worked out; it stays as it was until"
                    + " something changes on them: {}", left);
        }
    }

    /** The GM's "recalculate" button. */
    public void recalculateNow(UUID mapId) {
        FogContext before = lockedContext(mapId);
        GameMap map = foggedMap(mapId);
        // Sent even when nothing changed: the GM's button also brings every client up to date.
        recalculate(map, before, true);
    }

    /**
     * The GM's "reset exploration" button: forgets everything the players have ever seen. With automatic
     * recalculation the fog starts over from what the PCs can see right now; without it the players see nothing
     * until the GM recalculates. Drops the stored bitmaps, then broadcasts the loss of what is no longer visible.
     */
    public void resetExploration(UUID mapId) {
        FogContext before = lockedContext(mapId);
        GameMap map = foggedMap(mapId);
        states.findById(mapId).ifPresent(states::delete);
        passed.take(mapId); // nor what a PC passed just before
        undo.forgetFog(map.getSessionId(), mapId); // an undone picture must not bring back what was explored
        if (map.isAutoRecalculateFog()) {
            recalculate(map, before, false);
        } else {
            publish(map, before, fogOf(map, null), null);
        }
    }

    /** The map, for one of the GM's fog buttons, which only a map with fog of war has. */
    private GameMap foggedMap(UUID mapId) {
        GameMap map = maps.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
        if (!map.isFogEnabled()) {
            throw Errors.badRequest("Fog of war is not enabled");
        }
        return map;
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
            recalculate(map, before, wasFog);
        } else if (!fog && wasFog) {
            // Everything is revealed again.
            if (map.isDark()) {
                lights.changed(id);
            }
            FogUpdate update = diff(map, before, FogContext.disabled(), null, null);
            events.publishEvent(new FogChanged(sessionId, id, BoardEvent.fogUpdated(id, FogUpdate.stateOnly(null)),
                    BoardEvent.fogUpdated(id, update)));
        }
    }

    /**
     * A new board size makes the old bitmaps meaningless: forget them and start over. With automatic recalculation the
     * fog starts over from what the PCs can see right now; without it the players see nothing until the GM
     * recalculates, as after {@link #resetExploration}. {@code before} is what the players saw, captured by the caller
     * with {@link #lockedContext} before it modified the map.
     */
    public void onWorldSizeChanged(GameMap map, FogContext before) {
        passed.take(map.getId()); // ways on the board as it was
        states.findById(map.getId()).ifPresent(states::delete);
        if (!map.isFogEnabled()) {
            return;
        }
        if (map.isAutoRecalculateFog()) {
            recalculate(map, before, false);
        } else {
            publish(map, before, fogOf(map, null), null);
        }
    }

    /**
     * The map became another one, with other walls: forget what was seen of the old one. Its walls are not committed yet,
     * so nothing is worked out from them here: with automatic recalculation that follows the commit, without it the
     * players see nothing until the GM recalculates. {@code before} is what the players saw, captured by the caller with
     * {@link #lockedContext} before it modified the map.
     */
    public void onMapReplaced(GameMap map, FogContext before) {
        passed.take(map.getId()); // ways on the map as it was
        states.findById(map.getId()).ifPresent(states::delete);
        undo.forgetFog(map.getSessionId(), map.getId()); // nor what was explored of the map before
        if (map.isFogEnabled()) {
            publish(map, before, fogOf(map, null), null);
            autoRecalculate(map.getId());
        }
    }

    /**
     * The map's fog state as this transaction has it, copied, for putting back with {@link #putBack} when a picture
     * change that drops it is undone; null when the map has none. The caller has taken the campaign's turn with
     * {@link #lockedContext}.
     */
    @Nullable Bitmaps kept(UUID mapId) {
        Bitmaps stored = stored(mapId);
        return stored == null ? null : stored.copy();
    }

    /**
     * The board is again where and as large as it was when {@code kept} was taken from it (see {@link #kept}): the undo
     * of a picture change. What the PCs had explored then and the walls they had seen come back. With automatic
     * recalculation what they see is worked out from where they are now, as for a new picture, since what they saw
     * then may be hidden from them now; without it they see nothing until the GM recalculates, as after a new picture.
     * With none kept, the fog starts over as after any change of the board's size. {@code before} is what the players
     * saw, captured by the caller with {@link #lockedContext} before it modified the map.
     */
    void putBack(GameMap map, FogContext before, @Nullable Bitmaps kept) {
        passed.take(map.getId()); // ways on the map as it was
        if (kept == null) {
            onWorldSizeChanged(map, before);
            return;
        }
        if (map.isAutoRecalculateFog()) {
            // The recalculation takes only what was explored and seen of the walls from it; with fog off, turning it
            // on recalculates.
            write(map.getId(), kept);
            if (map.isFogEnabled()) {
                recalculate(map, before, false);
            }
            return;
        }
        showNothingInView(map, before, kept);
    }

    /** Has the players see nothing of the map now, but what {@code kept} says they have explored. */
    private void showNothingInView(GameMap map, FogContext before, Bitmaps kept) {
        int originX = map.getOriginX();
        int originY = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();
        FogGrid nothingInView = FogGrid.empty(originX, originY, width, height);
        write(map.getId(), new Bitmaps(nothingInView.toBytes(), kept.explored(), null, kept.seenWalls()));
        if (map.isFogEnabled()) {
            publish(map, before, new FogContext(true, nothingInView,
                    FogGrid.fromBytes(originX, originY, width, height, kept.explored()), null,
                    SeenWalls.fromBytes(kept.seenWalls()), map.getGridShape()), null);
        }
    }

    /**
     * What explored land shows of the map, as this transaction has it: its walls (doors, windows and secret doors, and
     * how they are), its objects, the GM's drawings and its floors, every detail of them, as a short text (a SHA-256
     * digest) that stays the same exactly as long as none of them is added, changed or removed. The players' own
     * drawings, which they see whatever the fog, and the tokens, which are shown where the PCs see them now, are left
     * out. The undo of a picture change compares it with what it was then (see {@link UndoStash.Left#isOn}).
     */
    String shownOnExploredLand(GameMap map) {
        return shownOnExploredLand(state.current(map.getSessionId(), Set.copyOf(SHOWN_ON_EXPLORED_LAND)), map.getId());
    }

    /** What {@link #shownOnExploredLand(GameMap)} gives for these maps of the campaign, which is read once for all. */
    Map<UUID, String> shownOnExploredLand(UUID sessionId, Set<UUID> mapIds) {
        if (mapIds.isEmpty()) {
            return Map.of();
        }
        CampaignRows rows = state.current(sessionId, Set.copyOf(SHOWN_ON_EXPLORED_LAND));
        return mapIds.stream().collect(Collectors.toMap(Function.identity(), id -> shownOnExploredLand(rows, id)));
    }

    private static String shownOnExploredLand(CampaignRows rows, UUID mapId) {
        MessageDigest digest = sha256();
        for (Kind<?> kind : SHOWN_ON_EXPLORED_LAND) {
            List<byte[]> things = rows.group(kind, mapId).stream()
                    .map(Stored::row)
                    .filter(row -> !(row instanceof StrokeRow stroke && stroke.playerDrawn()))
                    .map(Record::toString)
                    .sorted()
                    .map(text -> text.getBytes(StandardCharsets.UTF_8))
                    .toList();
            digest.update(ByteBuffer.allocate(Integer.BYTES).putInt(things.size()).array());
            for (byte[] thing : things) {
                // Each with its length first, so that no texts in one run together into another's.
                digest.update(ByteBuffer.allocate(Integer.BYTES).putInt(thing.length).array());
                digest.update(thing);
            }
        }
        return HexFormat.of().formatHex(digest.digest());
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every Java has SHA-256", e);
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
        Bitmaps state = stored(id);
        if (state == null) {
            onWorldSizeChanged(map, before);
            return;
        }
        int originX = map.getOriginX();
        int originY = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();
        FogGrid visible = FogGrid.fromBytes(oldOriginX, oldOriginY, oldWidth, oldHeight, state.visible())
                .movedTo(originX, originY, width, height);
        FogGrid explored = FogGrid.fromBytes(oldOriginX, oldOriginY, oldWidth, oldHeight, state.explored())
                .movedTo(originX, originY, width, height);
        FogGrid dim = state.dim() == null ? null
                : FogGrid.fromBytes(oldOriginX, oldOriginY, oldWidth, oldHeight, state.dim())
                        .movedTo(originX, originY, width, height);
        write(id, new Bitmaps(visible.toBytes(), explored.toBytes(), bytes(dim), state.seenWalls()));
        if (!map.isFogEnabled()) {
            return;
        }
        FogContext after = new FogContext(true, visible, explored, dim, SeenWalls.fromBytes(state.seenWalls()),
                map.getGridShape());
        publish(map, before, after, null);
    }

    // ---- the calculation ----

    /**
     * Calculates what the PCs see and have explored, stores it and tells everybody, for a request. The caller has taken
     * the map's campaign's turn (see {@link #lockedContext}) before it read {@code before}. When no thread is free for
     * it soon, the automatic recalculation does it after the commit. The players keep what they see until then if it
     * {@code stands}, as it is what they saw before the change too; otherwise they see nothing but what is explored.
     *
     * @throws ResponseStatusException 503 when no thread is free for it and the map is recalculated by the GM alone:
     *                                 later it could show what the GM has changed or hidden since
     */
    private void recalculate(GameMap map, FogContext before, boolean stands) {
        UUID id = map.getId();
        Scene scene = scene(map);
        FogThreads.Result<Seen> seen = threads.onRequestInTurn(map.getSessionId(), scene.heavy(),
                map.isAutoRecalculateFog(), mostSeeing, most -> see(map, scene, most));
        if (seen != null) {
            keep(map, before, scene, seen.value(), false);
            if (map.isAutoRecalculateFog()) {
                againIfCutShort(id, seen.whole());
            } else {
                cutShort.remove(id); // counted anew once the GM has it recalculated by itself again
            }
            return;
        }
        if (!map.isAutoRecalculateFog()) {
            throw Errors.unavailable("The server is busy, so the fog of war was not updated; try again in a moment");
        }
        if (!stands) {
            Bitmaps stored = scene.state();
            if (stored == null) {
                publish(map, before, fogOf(map, null), null);
            } else {
                showNothingInView(map, before, stored);
            }
        }
        autoRecalculate(id);
    }

    /**
     * What a recalculation works with: the map's board, who looks, what shines, what is stored of the fog, what the
     * walls keep, and whether it looks to take long.
     */
    private record Scene(Board board, List<FogCalculator.Eye> eyes, @Nullable List<Lamp> lamps, @Nullable Bitmaps state,
                         FogCalculator.Memo memo, boolean heavy) {
    }

    /** What the PCs see and have explored of a map, as a recalculation finds it. */
    private record Seen(FogGrid visible, FogGrid explored, @Nullable FogGrid dim, SeenWalls walls) {
    }

    /**
     * The map's board, read once for the calculation and for what the players gain or lose by it. As committed, from the
     * board caches: a recalculation changes no tokens, walls, objects or drawings, and every caller runs it after its
     * own changes are committed, or makes none; nothing else commits in the turn.
     */
    private Scene scene(GameMap map) {
        UUID id = map.getId();
        UUID sessionId = map.getSessionId();
        Board board = new Board(caches.walls().committedOnMap(sessionId, id), tokenCache.committedOnMap(sessionId, id),
                caches.objects().committedOnMap(sessionId, id), caches.strokes().committedOnMap(sessionId, id),
                caches.floors().committedOnMap(sessionId, id));
        List<FogCalculator.Eye> eyes = board.tokens().stream()
                .filter(token -> token.type() == TokenType.PC && token.visionRadius() > 0)
                .map(token -> eye(token, map))
                .toList();
        List<Lamp> lamps = map.isDark() ? lamps(board.objects(), board.tokens()) : null;
        // In the campaign's turn: what is stored is what the caller read in it, unless the caller deleted it since.
        // The PCs that stand where they stood, and the lamps, see and light what they did: kept with the walls.
        return new Scene(board, eyes, lamps, stored(id), caches.walls().committedFogMemo(sessionId, id),
                FogThreads.isHeavy(eyes.size(), lamps == null ? 0 : lamps.size(), WallDto.lineCount(board.walls()),
                        board.objects()));
    }

    /** What the PCs see now, with it added to what they had explored: a calculation alone (see {@link FogThreads}). */
    private static FogThreads.Result<Seen> see(GameMap map, Scene scene, Duration most) {
        int originX = map.getOriginX();
        int originY = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();
        Bitmaps state = scene.state();
        List<WallDto> walls = scene.board().walls();
        FogGrid explored = state == null ? FogGrid.empty(originX, originY, width, height)
                : FogGrid.fromBytes(originX, originY, width, height, state.explored());
        FogGrid visible = FogGrid.empty(originX, originY, width, height);
        FogGrid dim = map.isDark() ? visible.emptied() : null;
        SeenWalls seenWalls = state == null ? SeenWalls.none() : SeenWalls.fromBytes(state.seenWalls());
        seenWalls.retain(walls.stream().map(WallDto::id).collect(Collectors.toSet())); // forget deleted walls
        boolean whole = FogCalculator.see(walls, scene.board().objects(), scene.eyes(), scene.lamps(), visible, dim,
                seenWalls, most, scene.memo());
        explored.or(visible);
        return new FogThreads.Result<>(new Seen(visible, explored, dim, seenWalls), whole);
    }

    /** Adds what PCs saw along the ways to what is explored, for a run in the background. */
    private void explore(GameMap map, Scene scene, Seen seen, List<PassedWays.Way> ways, boolean isHeavy) {
        Board board = scene.board();
        List<FogCalculator.Walk> walks = ways.stream().map(way -> walk(map, board, way)).toList();
        long[] took = threads.calculate(isHeavy, () -> FogCalculator.explore(board.walls(), board.objects(), walks,
                scene.lamps(), seen.explored(), seen.walls(), MOST_EXPLORING, scene.memo()));
        for (int i = 0; i < took.length; i++) {
            passed.took(ways.get(i), took[i]);
        }
    }

    /**
     * Stores what a recalculation found and tells everybody. An automatic one ({@code skipUnchanged}) whose result is
     * what is stored already stores and sends nothing: the GM moving a wall or door no PC can see, for one.
     */
    private void keep(GameMap map, FogContext before, Scene scene, Seen seen, boolean skipUnchanged) {
        Bitmaps now = new Bitmaps(seen.visible().toBytes(), seen.explored().toBytes(), bytes(seen.dim()),
                seen.walls().toBytes());
        if (scene.state() != null && skipUnchanged && before.enabled() && scene.state().sameAs(now)) {
            return;
        }
        write(map.getId(), now);

        FogContext after = new FogContext(true, seen.visible(), seen.explored(), seen.dim(), seen.walls(),
                map.getGridShape());
        publish(map, before, after, scene.board());
    }

    /** The PC on its way, with the light it carried then, as the lamp it carries now stands where it is now. */
    private static FogCalculator.Walk walk(GameMap map, Board board, PassedWays.Way way) {
        TokenDto pc = way.token();
        FogCalculator.Eye eye = eye(pc, map);
        List<FogCalculator.Eye> eyes = way.spots().stream()
                .map(p -> new FogCalculator.Eye(p.x(), p.y(), eye.radiusSquares(), eye.darkSquares())).toList();
        List<TokenDto> now = board.tokens().stream().filter(token -> token.id().equals(pc.id())).toList();
        return new FogCalculator.Walk(eyes, lampOf(List.of(pc)), lampOf(now));
    }

    private static @Nullable Lamp lampOf(List<TokenDto> token) {
        List<Lamp> lamps = lamps(List.of(), token);
        return lamps.isEmpty() ? null : lamps.getFirst();
    }

    /**
     * Where a PC looks from and how far it sees, all of it and in the dark: from its center, as far beyond its edge as
     * a PC of one square sees beyond its own (see {@link TokenSize#extraReach}). Seeing nothing stays nothing.
     */
    static FogCalculator.@NonNull Eye eye(TokenDto token, GameMap map) {
        double extra = TokenSize.extraReach(token.size());
        int dark = Math.max(token.darkSight(), map.ambientVision(token.visionRadius()));
        int vision = token.visionRadius();
        return new FogCalculator.Eye(token.x(), token.y(), vision > 0 ? vision + extra : 0, dark > 0 ? dark + extra : 0);
    }

    /** A map's walls, tokens, objects, drawings and floors, as a recalculation read them. */
    private record Board(List<WallDto> walls, List<TokenDto> tokens, List<MapObjectDto> objects,
                         List<StrokeDto> strokes, List<FloorDto> floors) {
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
        List<MapObjectDto> mapObjects = caches.objects().onMap(sessionId, mapId);
        GameMap map = maps.findById(mapId).orElse(null);
        boolean dark = map != null && map.isDark();
        List<WallDto> walls = caches.walls().onMap(sessionId, mapId);
        List<Lamp> lamps = dark ? lamps(mapObjects, tokenCache.onMap(sessionId, mapId)) : null;
        FogCalculator.Eye eye = new FogCalculator.Eye(x, y, radius, dark ? map.ambientVision(radius) : 0);
        // What the lamps light is worked out already, more often than not.
        FogCalculator.Memo memo = caches.walls().fogMemo(sessionId, mapId);
        boolean heavy = FogThreads.isHeavy(1, lamps == null ? 0 : lamps.size(), WallDto.lineCount(walls), mapObjects);
        return threads.onRequest(sessionId, heavy, mostSeeing, most -> {
            FogGrid visible = base.visible().copy();
            FogGrid explored = base.explored().copy();
            SeenWalls seenWalls = SeenWalls.fromBytes(base.seenWalls().toBytes());
            FogGrid dim = !dark ? null : base.dim() == null ? visible.copy() : base.dim().copy();
            boolean whole = FogCalculator.see(walls, mapObjects, List.of(eye), lamps, visible, dim, seenWalls, most,
                    memo);
            explored.or(visible);
            return new FogThreads.Result<>(new FogContext(true, visible, explored, dim, seenWalls, base.shape()),
                    whole);
        });
    }

    /** The lights that are lit on a map: the objects that shine and the lights tokens carry. */
    static @NonNull List<Lamp> lamps(List<MapObjectDto> objects, List<TokenDto> tokens) {
        return LightService.lit(objects, tokens).stream().map(LightService.Shining::lamp).toList();
    }

    /**
     * Sends the new fog to the GM, and to the players together with what they gain or lose by the change, once it
     * commits. {@code board} is the board as just read, or null to read it.
     */
    private void publish(GameMap map, FogContext before, FogContext after, @Nullable Board board) {
        UUID id = map.getId();
        FogDto dto = after.toDto();
        if (map.isDark()) {
            lights.changed(id); // the players get the light of what they have explored
        }
        FogDto gmDto = after.toGmDto(board != null ? board.walls() : caches.walls().onMap(map.getSessionId(), id));
        events.publishEvent(new FogChanged(map.getSessionId(), id,
                BoardEvent.fogUpdated(id, FogUpdate.stateOnly(gmDto)),
                BoardEvent.fogUpdated(id, diff(map, before, after, dto, board))));
    }

    /** Which tokens, drawings, walls, objects and floors the players gain or lose when going from one state to the other. */
    private @NonNull FogUpdate diff(GameMap map, FogContext before, FogContext after, FogDto dto,
                                    @Nullable Board read) {
        boolean hideStateTurns = map.isStateTurnsGmOnly();
        // Without the recalculation's board, the change being sent may be in this transaction: read it as it sees it.
        UUID sessionId = map.getSessionId();
        UUID mapId = map.getId();
        Board board = read != null ? read : new Board(caches.walls().onMap(sessionId, mapId),
                tokenCache.onMap(sessionId, mapId), caches.objects().onMap(sessionId, mapId),
                caches.strokes().onMap(sessionId, mapId), caches.floors().onMap(sessionId, mapId));
        boolean hideTime = timeHidden(state.committed(sessionId), sessionId);
        // Fog updates are only sent to players, who never see the character id.
        Change<TokenDto> tokenChange = change(board.tokens(), before, after,
                (fog, token) -> fog.tokenVisible(token.type(), token.revealed(), token.x(), token.y(), token.size()),
                token -> token.redacted(hideStateTurns, hideTime, entry -> CombatDto.playersKnow(map.getCombat(), entry,
                        board.tokens(), after)), TokenDto::id);
        // What is known of drawings, objects and floors is told by what is explored alone: a PC moving about where the
        // PCs have been before changes none of it, and one that explores more hides none of it.
        FogContext.Explored explored = after.exploredSince(before);
        List<StrokeDto> fogged = foggedStrokes(board.strokes(), before, after, explored);
        Change<StrokeDto> strokeChange = change(fogged, before, after,
                (fog, stroke) -> fog.strokeVisible(stroke.playerDrawn(), stroke.points()), UnaryOperator.identity(),
                StrokeDto::id, explored);
        Change<WallDto> wallChange = wallChange(board.walls(), before, after);
        Change<MapObjectDto> objectChange = change(board.objects(), before, after, FogContext::objectVisible,
                object -> object.forPlayers(board.objects()), MapObjectDto::id, explored);
        Change<FloorDto> floorChange = change(board.floors(), before, after, FogContext::floorVisible,
                UnaryOperator.identity(), FloorDto::id, explored);
        return new FogUpdate(dto, tokenChange.revealed(), tokenChange.hidden(), strokeChange.revealed(),
                strokeChange.hidden(), wallChange.revealed(), wallChange.hidden(), objectChange.revealed(),
                objectChange.hidden(), floorChange.revealed(), floorChange.hidden());
    }

    /**
     * The drawings of which the players may know more or less going from one fog to the other, where what is explored
     * is as {@code explored} says since before: never the players' own, which are seen whatever the fog; none when the
     * same is explored; and when more is, only those that come where more is explored (see
     * {@link FogContext#strokeReaches}), so that a map's other drawings are not gone along again.
     */
    static @NonNull List<StrokeDto> foggedStrokes(List<StrokeDto> strokes, FogContext before, FogContext after,
                                                  FogContext.Explored explored) {
        if (explored == FogContext.Explored.SAME) {
            return List.of();
        }
        if (explored == FogContext.Explored.MORE) {
            Box more = after.moreExploredSince(before);
            return strokes.stream()
                    .filter(stroke -> !stroke.playerDrawn() && FogContext.strokeReaches(stroke.points(), more))
                    .toList();
        }
        return strokes.stream().filter(stroke -> !stroke.playerDrawn()).toList();
    }

    /**
     * The things the players come to know going from one fog to the other, as {@code sent} makes them, and the ids
     * of those they no longer know; {@code known} tells whether a fog lets the players know a thing.
     */
    private static <T> @NonNull Change<T> change(List<T> things, FogContext before, FogContext after,
                                                 BiPredicate<FogContext, T> known, UnaryOperator<T> sent,
                                                 Function<T, UUID> id) {
        return change(things, before, after, known, sent, id, FogContext.Explored.OTHER);
    }

    /**
     * As {@link #change}, for things of which {@code known} is told by what is explored alone, which is as
     * {@code explored} says since before (see {@link FogContext#exploredSince}): with the same explored nothing is
     * asked, and with more a thing unknown now was unknown before, without asking.
     */
    static <T> @NonNull Change<T> change(List<T> things, FogContext before, FogContext after,
                                         BiPredicate<FogContext, T> known, UnaryOperator<T> sent,
                                         Function<T, UUID> id, FogContext.Explored explored) {
        List<T> revealed = new ArrayList<>();
        List<UUID> hidden = new ArrayList<>();
        if (explored == FogContext.Explored.SAME) {
            return new Change<>(revealed, hidden);
        }
        for (T thing : things) {
            boolean is = known.test(after, thing);
            if (!is && explored == FogContext.Explored.MORE) {
                continue;
            }
            boolean was = known.test(before, thing);
            if (!was && is) {
                revealed.add(sent.apply(thing));
            } else if (was && !is) {
                hidden.add(id.apply(thing));
            }
        }
        return new Change<>(revealed, hidden);
    }

    /**
     * As {@link #change} for walls, which can also change their look without appearing or disappearing: a found
     * secret door stops being shown as a plain wall once its center is explored.
     */
    private static @NonNull Change<WallDto> wallChange(List<WallDto> walls, FogContext before, FogContext after) {
        List<WallDto> revealed = new ArrayList<>();
        List<UUID> hidden = new ArrayList<>();
        for (WallDto full : walls) {
            WallDto was = before.playerView(full, walls);
            WallDto is = after.playerView(full, walls);
            if (is != null && !is.equals(was)) {
                revealed.add(is);
            } else if (was != null && is == null) {
                hidden.add(full.id());
            }
        }
        return new Change<>(revealed, hidden);
    }

    /** The map's fog as kept: none for a map without fog, nothing seen for one whose fog state is not made yet. */
    private static FogContext fogOf(GameMap map, @Nullable Stored fog) {
        if (!map.isFogEnabled()) {
            return FogContext.disabled();
        }
        int x = map.getOriginX();
        int y = map.getOriginY();
        int width = map.getWorldWidth();
        int height = map.getWorldHeight();
        if (fog == null) {
            return new FogContext(true, FogGrid.empty(x, y, width, height), FogGrid.empty(x, y, width, height),
                    null, SeenWalls.none(), map.getGridShape());
        }
        FogStateRow row = (FogStateRow) fog.row();
        return new FogContext(true, FogGrid.fromBytes(x, y, width, height, row.visible()),
                FogGrid.fromBytes(x, y, width, height, row.explored()),
                row.dim() == null ? null : FogGrid.fromBytes(x, y, width, height, row.dim()),
                SeenWalls.fromBytes(row.seenWalls()), map.getGridShape());
    }

    private static byte @Nullable [] bytes(@Nullable FogGrid grid) {
        return grid == null ? null : grid.toBytes();
    }

    /** The bitmaps of the map's fog state, as this transaction has them; null when there are none. */
    private @Nullable Bitmaps stored(UUID mapId) {
        return states.findById(mapId)
                .map(s -> new Bitmaps(s.getVisible(), s.getExplored(), s.getDim(), s.getSeenWalls()))
                .orElse(null);
    }

    /** Keeps the map's new fog state, to be written with the rest of the transaction's changes. */
    private void write(UUID mapId, Bitmaps now) {
        FogState fog = states.findById(mapId).orElse(null);
        if (fog == null) {
            states.save(new FogState(mapId, now.visible(), now.explored(), now.dim(), now.seenWalls()));
            return;
        }
        fog.setVisible(now.visible());
        fog.setExplored(now.explored());
        fog.setDim(now.dim());
        fog.setSeenWalls(now.seenWalls());
        fog.setUpdatedAt(Instant.now());
    }
}
