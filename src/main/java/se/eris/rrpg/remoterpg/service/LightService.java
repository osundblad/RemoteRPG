package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.TokenSize;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.GlowDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.fog.Lamp;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.lang.ref.SoftReference;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.function.Supplier;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where the lights of a dark map shine, for the clients to draw: worked out from the walls and objects when it is asked
 * for, and sent when it changed. Nothing of it is stored. A GM gets all of it, the players the light that falls on what
 * they have explored, and of a light an NPC carries only what falls where the PCs see, as they see the NPC itself. Where a
 * light stands they are told only once they know the ground beside it. In what order the lights come tells nobody what
 * they are on.
 */
@Slf4j
@Service
public class LightService {

    /** What a light is on: an object, or the token that carries it. */
    enum Bearer { OBJECT, PC, NPC }

    /** A light that is lit, as a lamp on the map. */
    record Shining(Lamp lamp, Light light, Bearer bearer) {
    }

    /** How bright a light is whose place the players do not know, as part of its brightness: as well out from a lamp. */
    private static final double EVEN = 0.5;

    /** How far off, in lengths of the cells it lights, an even light is said to fade: too far for it to show. */
    private static final int EVEN_REACH = 100;

    /**
     * How near a light, in board pixels, the ground must be known for its place to be: a lamp at a wall may not light
     * the middle of its own cell, but that of one next to it.
     */
    private static final double BESIDE = 2.0 * FogGrid.BASE_CELL;

    /** What was last sent about a map, as a digest of each: the lights of a large map may be megabytes. */
    private record Sent(String gm, String players) {
    }

    /** One order for the same lights, whatever they are on: by what is sent of them. */
    private static final Comparator<GlowDto> BY_CONTENT = Comparator.comparingInt(GlowDto::top)
            .thenComparingInt(GlowDto::left).thenComparingInt(GlowDto::rows).thenComparingInt(GlowDto::cols)
            .thenComparing(GlowDto::cells, Comparator.nullsFirst(Comparator.naturalOrder()))
            .thenComparing(GlowDto::runs, Comparator.nullsFirst(Comparator.naturalOrder())).thenComparingDouble(GlowDto::x).thenComparingDouble(GlowDto::y)
            .thenComparingDouble(GlowDto::radius).thenComparing(GlowDto::color)
            .thenComparingDouble(GlowDto::intensity);

    /** Where the lights of a map shine, kept with each state of its campaign. */
    record ShoneView(UUID mapId) {
    }

    /**
     * How long it is worked out where the lights of a heavy map (see {@link FogThreads}) shine, before the rest are left
     * dark.
     */
    private static final Duration MOST_SHINING = Duration.ofSeconds(1);
    /**
     * How many more times in a row it is worked out in the background when that was not enough. What was worked out is
     * kept with the walls, so that each time comes further.
     */
    static final int MOST_AGAIN = 3;

    /** What the light of a map is worked out from: the map, and the walls, objects and tokens on it. */
    private static final Set<Kind<?>> SHINE = Set.of(Kinds.GAME_MAP, Kinds.WALL, Kinds.MAP_OBJECT, Kinds.TOKEN);

    private final GameMapRepository maps;
    private final FogService fog;
    private final BoardCaches caches;
    private final ApplicationEventPublisher events;
    private final PlayState state;
    private final FogThreads threads;
    /** The changes to send, one map at a time and merged. */
    private final CoalescingRunner<UUID> updates;
    private final ConcurrentHashMap<UUID, Sent> sent = new ConcurrentHashMap<>();
    /** {@link #MOST_SHINING}. */
    private final Duration mostShining;
    /** How many times the time was not enough for a map, since it last was; no more than one past the most there are. */
    private final ConcurrentHashMap<UUID, Integer> cutShort = new ConcurrentHashMap<>();

    /*
     * The runner is handed this service's method before the constructor ends, but calls it only once a run is asked
     * for, which no one can do before the service is made: the "this" escape javac warns of does no harm.
     */
    @Autowired
    @SuppressWarnings("this-escape")
    public LightService(GameMapRepository maps, FogService fog, BoardCaches caches, ApplicationEventPublisher events,
                        PlatformTransactionManager transactions, FogThreads threads, PlayState state) {
        this(maps, fog, caches, events, transactions, threads, state, MOST_SHINING);
    }

    /** {@code mostShining}: how long the light of a heavy map is worked out. */
    @SuppressWarnings("this-escape")
    LightService(GameMapRepository maps, FogService fog, BoardCaches caches, ApplicationEventPublisher events,
                 PlatformTransactionManager transactions, FogThreads threads, PlayState state, Duration mostShining) {
        this.mostShining = mostShining;
        this.threads = threads;
        this.maps = maps;
        this.fog = fog;
        this.caches = caches;
        this.events = events;
        this.state = state;
        this.updates = CoalescingRunner.inOwnTransaction(threads.runs(), transactions, true, this::send, log,
                "Working out the light on map {} failed");
    }

    /**
     * The lights that are lit: of the objects that shine, hidden or not, and those that tokens carry, which shine as far
     * beyond a big token's edge as beyond one of one square (see {@link TokenSize#extraReach}).
     */
    static List<Shining> lit(List<MapObjectDto> objects, List<TokenDto> tokens) {
        List<Shining> lit = new ArrayList<>();
        objects.forEach(o -> add(lit, o.light(), o.x(), o.y(), 0, Bearer.OBJECT));
        tokens.forEach(t -> add(lit, t.light(), t.x(), t.y(), TokenSize.extraReach(t.size()),
                t.type() == TokenType.PC ? Bearer.PC : Bearer.NPC));
        return lit;
    }

    private static void add(List<Shining> lit, @Nullable Light light, double x, double y, double extraSquares,
                            Bearer bearer) {
        if (light != null && light.lit()) {
            lit.add(new Shining(new Lamp(x, y, (light.range() + extraSquares) * SQUARE, light.shadows(),
                    bearer == Bearer.PC), light, bearer));
        }
    }

    /** Where the map's lights shine, as far as {@code known} lets the players know; all of it for a disabled fog. */
    public List<GlowDto> glows(GameMap map, FogContext known) {
        return glows(map, shone(map), known, false);
    }

    /**
     * As {@link #glows(GameMap, Shone, FogContext)}, on a thread that calculates; without waiting for one for none. It
     * takes a moment for any map, as what takes long is worked out already, unless the fog is of another board: then
     * each light is moved to that, as for a heavy map.
     */
    private List<GlowDto> glows(GameMap map, Shone shone, FogContext known, boolean inBackground) {
        if (shone.lit().isEmpty()) {
            return List.of();
        }
        Supplier<List<GlowDto>> work = () -> glows(map, shone, known);
        boolean heavy = !sameBoard(board(map), known);
        return inBackground ? threads.inBackground(map.getSessionId(), heavy, work)
                : threads.onRequest(map.getSessionId(), heavy, work);
    }

    /**
     * The lights that are lit on a map, the cells of its board each shines on, and whether each stands open: with
     * nothing between it and the middle of its own cell. That is asked only of those that walls do not stop, and said
     * of no other. All in the same order. The cells are kept, not the outlines they are from: among very many walls
     * those have thousands of corners each, and take far longer to draw than the cells to go through. Not {@code whole}
     * when the time was not enough: then some are left dark.
     */
    record Shone(List<Shining> lit, List<FogGrid.Patch> cells, List<Boolean> open, boolean whole) {

        private static final Shone NONE = new Shone(List.of(), List.of(), List.of(), true);
    }

    /**
     * Where the map's lights shine; none where nothing is drawn. It is worked out once for each state of the campaign
     * and kept with it (see {@code CampaignRows.view}), so everybody who enters or loads the board while nothing that
     * the light depends on changes gets what was worked out already, and those who ask at the same time what the first
     * of them worked out. Within a transaction that changed the map or what is on it, it is worked out from the changes,
     * and kept until the transaction changes them again.
     */
    Shone shone(GameMap map) {
        return shone(map, false);
    }

    private Shone shone(GameMap map, boolean inBackground) {
        // Nothing is drawn over a picture that has its light painted in.
        if (!map.isDark() || map.isBakedLighting()) {
            return Shone.NONE;
        }
        CampaignRows rows = state.current(map.getSessionId(), SHINE);
        if (rows == null) {
            return shine(map, inBackground, new KeptShone());
        }
        KeptShone kept = rows.view(new ShoneView(map.getId()), KeptShone::new);
        Shone made = kept.get(inBackground && goesOn(map.getId()));
        if (made == null) {
            made = shine(map, inBackground, kept);
        }
        if (!made.whole() && !inBackground && goesOn(map.getId())) {
            updates.request(map.getId()); // the rest is worked out there, and everybody told
        }
        return made;
    }

    /** Whether the light of a map that the time was not enough for is still worked out further. */
    private boolean goesOn(UUID mapId) {
        return cutShort.getOrDefault(mapId, 0) <= MOST_AGAIN;
    }

    /**
     * Has the light of a map that the time was not enough for worked out further. A few times in all until the time is
     * enough: on a map it never is, each change would otherwise cost as many.
     */
    private void againIfCutShort(UUID mapId, Shone shone) {
        if (shone.whole()) {
            if (!shone.lit().isEmpty()) { // that nothing shines says nothing of the time it takes
                cutShort.remove(mapId);
            }
            return;
        }
        int times = cutShort.merge(mapId, 1, (before, _) -> Math.min(before + 1, MOST_AGAIN + 2));
        if (times <= MOST_AGAIN) {
            updates.request(mapId);
        } else if (times == MOST_AGAIN + 1) {
            log.info("Where the lights of map {} shine takes too long to work out; the rest are left dark", mapId);
        }
    }

    /**
     * What was worked out for a map as a state of its campaign has it, once it was, for as long as the memory is not
     * needed for something else: the cells of a thousand lamps that reach far take some ten megabytes.
     */
    private static final class KeptShone {

        private volatile SoftReference<Shone> made = new SoftReference<>(null);

        /** {@code onlyWhole}: nothing when the time was not enough for it. */
        @Nullable Shone get(boolean onlyWhole) {
            Shone shone = made.get();
            return shone == null || onlyWhole && !shone.whole() ? null : shone;
        }

        void keep(Shone shone) {
            made = new SoftReference<>(shone);
        }
    }

    /**
     * Where the lights of the dark map shine, worked out from what is on it as the transaction under way sees it, or
     * what {@code kept} has by the time it is this one's turn. It is given what is worked out before the next one's
     * turn, who finds it there.
     */
    private Shone shine(GameMap map, boolean inBackground, KeptShone kept) {
        UUID sessionId = map.getSessionId();
        List<MapObjectDto> objects = caches.objects().onMap(sessionId, map.getId());
        List<Shining> lit = lit(objects, caches.tokens().onMap(sessionId, map.getId()));
        if (lit.isEmpty()) {
            return Shone.NONE;
        }
        List<WallDto> walls = caches.walls().onMap(sessionId, map.getId());
        FogCalculator.Memo memo = caches.walls().fogMemo(sessionId, map.getId());
        List<Lamp> lamps = lit.stream().map(Shining::lamp).toList();
        FogGrid board = board(map);
        boolean heavy = FogThreads.isHeavy(0, lamps.size(), WallDto.lineCount(walls), objects);
        Function<Duration, FogThreads.Result<Shone>> work = most -> {
            long began = System.nanoTime();
            List<Boolean> open = lamps.stream().map(lamp -> {
                double[] middle = board.middleOf(lamp.x(), lamp.y());
                return !lamp.shadows() && FogCalculator.nothingBetween(walls, objects, lamp.x(), lamp.y(), middle[0],
                        middle[1], memo);
            }).toList();
            // A light that stays where it is shines where it did, whatever else moved: kept with the walls.
            List<FogGrid.Patch> cells = FogCalculator.lit(walls, objects, lamps, board, most, memo);
            boolean whole = System.nanoTime() - began <= most.toNanos();
            Shone shone = new Shone(lit, cells, open, whole);
            // What is not whole is all there is for now once it had the longest time there is.
            if (whole || most.equals(mostShining)) {
                kept.keep(shone);
            }
            return new FogThreads.Result<>(shone, whole);
        };
        boolean onlyWhole = inBackground && goesOn(map.getId());
        Supplier<@Nullable Shone> made = () -> kept.get(onlyWhole);
        return inBackground ? threads.inBackground(sessionId, heavy, mostShining, work, made)
                : threads.onRequest(sessionId, heavy, mostShining, work, made);
    }

    /** Whether the fog is of the map's board as it was read: the board may have been given another size since. */
    private static boolean sameBoard(FogGrid board, FogContext known) {
        return !known.enabled() || known.explored().sameCells(board);
    }

    /** The map's fog cells, none of them set. */
    private static FogGrid board(GameMap map) {
        return FogGrid.empty(map.getOriginX(), map.getOriginY(), map.getWorldWidth(), map.getWorldHeight());
    }

    /**
     * The glows of what shines, on the cells that {@code known} lets the players know, by what they are; none where that
     * is nowhere.
     */
    private static List<GlowDto> glows(GameMap map, Shone shone, FogContext known) {
        FogGrid board = board(map);
        boolean sameBoard = sameBoard(board, known);
        List<GlowDto> glows = new ArrayList<>();
        for (int i = 0; i < shone.lit().size(); i++) {
            Shining shining = shone.lit().get(i);
            Lamp lamp = shining.lamp();
            FogGrid cells = board.emptied();
            cells.add(shone.cells().get(i));
            if (!sameBoard) { // nothing lit may grow
                cells = cells.movedTo(known.explored());
            }
            if (known.enabled()) {
                // An NPC is known only while the PCs see it, so its light must not show where it walks meanwhile.
                cells.and(shining.bearer() == Bearer.NPC ? known.visible() : known.explored());
            }
            FogGrid.Patch patch = cells.patch();
            if (patch != null) {
                boolean placeKnown = !known.enabled() || shining.bearer() == Bearer.PC
                        || groundKnown(lamp, shone.open().get(i), cells);
                glows.add(placeKnown ? glow(shining, patch) : evenGlow(shining, patch));
            }
        }
        glows.sort(BY_CONTENT);
        return glows;
    }

    /**
     * Whether the players know the ground a lamp stands on, or right beside it, by the {@code cells} it lights that
     * they know. What a light that walls do not stop lights may lie on the other side of one, so there only its own
     * cell counts, and only when the lamp stands {@code open} (see {@link Shone}).
     */
    private static boolean groundKnown(Lamp lamp, boolean open, FogGrid cells) {
        boolean ownCell = cells.at(lamp.x(), lamp.y());
        return lamp.shadows() ? ownCell || cells.anyBeside(lamp.x(), lamp.y(), BESIDE) : ownCell && open;
    }

    /** The light on the cells of the patch, fading out from where it stands. */
    private static GlowDto glow(Shining shining, FogGrid.Patch patch) {
        Lamp lamp = shining.lamp();
        return glow(lamp.x(), lamp.y(), lamp.radius(), shining.light(), shining.light().intensity(), patch);
    }

    /**
     * The light on the cells of the patch, as bright on all of them: for players who do not know where it stands. How it
     * fades, in steps too, would tell them. What is said of its place is worked out from the patch alone.
     */
    private static GlowDto evenGlow(Shining shining, FogGrid.Patch patch) {
        double width = patch.cols() * patch.cell();
        double height = patch.rows() * patch.cell();
        return glow(patch.left() + width / 2, patch.top() + height / 2, EVEN_REACH * Math.max(width, height),
                shining.light(), shining.light().intensity() * EVEN, patch);
    }

    private static GlowDto glow(double x, double y, double radius, Light light, double intensity, FogGrid.Patch patch) {
        String runs = patch.toRuns();
        return new GlowDto(x, y, radius, light.color(), intensity, patch.left(), patch.top(), patch.cell(),
                patch.cols(), patch.rows(), runs == null ? patch.toBase64() : null, runs);
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onChanged(LightChanges.Changed changed) {
        updates.request(changed.mapId());
    }

    /** Whether nothing is waiting to be sent. */
    public boolean updatesDone() {
        return updates.idle();
    }

    /** Forgets what is kept of the maps' light and fog, which are gone: deleted, or with their campaign. */
    public void forget(Collection<UUID> mapIds) {
        mapIds.forEach(sent::remove);
        mapIds.forEach(cutShort::remove);
        fog.forget(mapIds);
    }

    /** Whether what was last sent about the map is kept, to tell what changed when it is next worked out. */
    boolean remembers(UUID mapId) {
        return sent.containsKey(mapId);
    }

    private void send(UUID mapId) {
        GameMap map = maps.findById(mapId).orElse(null);
        if (map == null) {
            sent.remove(mapId);
            cutShort.remove(mapId);
            return;
        }
        // The light is worked out once; only the players' is cut to what they know.
        Shone shone = shone(map, true);
        againIfCutShort(mapId, shone);
        FogContext known = fog.context(mapId);
        List<GlowDto> gm = glows(map, shone, FogContext.disabled(), true);
        List<GlowDto> players = glows(map, shone, known, true);
        Sent now = new Sent(digest(gm), digest(players));
        // When nothing was sent about a map since the server started, its boards may show any light: they are told of
        // none too.
        Sent before = sent.put(mapId, now);
        if (!now.equals(before)) {
            events.publishEvent(new FogChanged(map.getSessionId(), mapId,
                    before != null && now.gm().equals(before.gm()) ? null : BoardEvent.glowsUpdated(mapId, gm),
                    before != null && now.players().equals(before.players()) ? null
                            : BoardEvent.glowsUpdated(mapId, players)));
        }
    }

    /** The same for the same lights, and all but surely another for others. */
    static String digest(List<GlowDto> glows) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            glows.forEach(glow -> digest.update((glow + "\n").getBytes(StandardCharsets.UTF_8)));
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("Every Java has SHA-256", e);
        }
    }
}
