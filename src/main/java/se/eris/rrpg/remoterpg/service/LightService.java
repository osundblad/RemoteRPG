package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.TokenSize;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.GlowDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.Lamp;
import se.eris.rrpg.remoterpg.fog.Reach;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.store.CampaignRows;
import se.eris.rrpg.remoterpg.store.Kind;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Where the lights of a dark map shine, for the clients to draw: worked out from the walls and objects when it is asked
 * for, and sent when it changed. Nothing of it is stored. A GM gets all of it, the players the light that falls on what
 * they have explored.
 */
@Service
public class LightService {

    /** A light that is lit, as a lamp on the map. */
    record Shining(Lamp lamp, Light light) {
    }

    /** What was last sent about a map. */
    private record Sent(List<GlowDto> gm, List<GlowDto> players) {
    }

    /** Where the lights of a map shine, kept with each state of its campaign. */
    private record ShoneView(UUID mapId) {
    }

    /** What the light of a map is worked out from: the map, and the walls, objects and tokens on it. */
    private static final Set<Kind<?>> SHINE = Set.of(Kinds.GAME_MAP, Kinds.WALL, Kinds.MAP_OBJECT, Kinds.TOKEN);

    private static final Logger LOG = LoggerFactory.getLogger(LightService.class);

    private final GameMapRepository maps;
    private final FogService fog;
    private final BoardCaches caches;
    private final ApplicationEventPublisher events;
    private final PlayState state;
    /** The changes to send, one map at a time and merged. */
    private final CoalescingRunner<UUID> updates;
    private final ConcurrentHashMap<UUID, Sent> sent = new ConcurrentHashMap<>();

    /*
     * The runner is handed this service's method before the constructor ends, but calls it only once a run is asked
     * for, which no one can do before the service is made: the "this" escape javac warns of does no harm.
     */
    @SuppressWarnings("this-escape")
    public LightService(GameMapRepository maps, FogService fog, BoardCaches caches, ApplicationEventPublisher events,
                        PlatformTransactionManager transactions, @Qualifier("fogExecutor") Executor fogExecutor,
                        PlayState state) {
        this.maps = maps;
        this.fog = fog;
        this.caches = caches;
        this.events = events;
        this.state = state;
        this.updates = CoalescingRunner.inOwnTransaction(fogExecutor, transactions, true, this::send, LOG,
                "Working out the light on map {} failed");
    }

    /**
     * The lights that are lit: of the objects that shine, hidden or not, and those that tokens carry, which shine as far
     * beyond a big token's edge as beyond one of one square (see {@link TokenSize#extraReach}).
     */
    static List<Shining> lit(List<MapObjectDto> objects, List<TokenDto> tokens) {
        List<Shining> lit = new ArrayList<>();
        objects.forEach(o -> add(lit, o.light(), o.x(), o.y(), 0));
        tokens.forEach(t -> add(lit, t.light(), t.x(), t.y(), TokenSize.extraReach(t.size())));
        return lit;
    }

    private static void add(List<Shining> lit, @Nullable Light light, double x, double y, double extraSquares) {
        if (light != null && light.lit()) {
            lit.add(new Shining(new Lamp(x, y, (light.range() + extraSquares) * SQUARE, light.shadows()), light));
        }
    }

    /** Where the map's lights shine, as far as {@code known} lets the players know; all of it for a disabled fog. */
    public List<GlowDto> glows(GameMap map, FogContext known) {
        return glows(shone(map), known);
    }

    /** The lights that are lit on a map and where each shines, in the same order. */
    record Shone(List<Shining> lit, List<FogCalculator.Shine> shines) {

        private static final Shone NONE = new Shone(List.of(), List.of());
    }

    /**
     * Where the map's lights shine; none where nothing is drawn. It is worked out once for each state of the campaign
     * and kept with it (see {@code CampaignRows.view}), so everybody who enters or loads the board while nothing that
     * the light depends on changes gets what was worked out already. Within a transaction that changed the map or
     * what is on it, it is worked out from the changes, and not kept.
     */
    Shone shone(GameMap map) {
        // Nothing is drawn over a picture that has its light painted in.
        if (!map.isDark() || map.isBakedLighting()) {
            return Shone.NONE;
        }
        CampaignRows rows = state.current(map.getSessionId(), SHINE);
        return rows == null ? shine(map) : rows.view(new ShoneView(map.getId()), () -> shine(map));
    }

    /** Where the lights of the dark map shine, worked out from what is on it as the transaction under way sees it. */
    private Shone shine(GameMap map) {
        UUID sessionId = map.getSessionId();
        List<MapObjectDto> objects = caches.objects().onMap(sessionId, map.getId());
        List<Shining> lit = lit(objects, caches.tokens().onMap(sessionId, map.getId()));
        if (lit.isEmpty()) {
            return Shone.NONE;
        }
        // A light that stays where it is shines where it did, whatever else moved: kept with the walls.
        return new Shone(lit, FogCalculator.shine(caches.walls().onMap(sessionId, map.getId()), objects,
                lit.stream().map(Shining::lamp).toList(), caches.walls().fogMemo(sessionId, map.getId())));
    }

    /** The glows of what shines, cut short where {@code known} lets the players know no further. */
    private static List<GlowDto> glows(Shone shone, FogContext known) {
        List<Shining> lit = shone.lit();
        List<FogCalculator.Shine> shines = shone.shines();
        List<GlowDto> glows = new ArrayList<>();
        for (int i = 0; i < lit.size(); i++) {
            Lamp lamp = lit.get(i).lamp();
            Light light = lit.get(i).light();
            FogCalculator.Shine shine = shines.get(i);
            double[] polygon = known.enabled()
                    ? Reach.cut(shine.polygon(), shine.faces(), lamp.x(), lamp.y(), lamp.radius(), known.explored())
                    : shine.polygon();
            if (polygon.length > 0) {
                glows.add(new GlowDto(lamp.x(), lamp.y(), lamp.radius(), light.color(), light.intensity(),
                        encoded(polygon)));
            }
        }
        return glows;
    }

    private static String encoded(double[] polygon) {
        ByteBuffer buffer = ByteBuffer.allocate(polygon.length * Float.BYTES);
        for (double value : polygon) {
            buffer.putFloat((float) value);
        }
        return Base64.getEncoder().encodeToString(buffer.array());
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onChanged(LightChanges.Changed changed) {
        updates.request(changed.mapId());
    }

    /** Whether nothing is waiting to be sent. */
    public boolean updatesDone() {
        return updates.idle();
    }

    /** Forgets what was last sent about the maps, which are gone: deleted, or with their campaign. */
    public void forget(Collection<UUID> mapIds) {
        mapIds.forEach(sent::remove);
    }

    /** Whether what was last sent about the map is kept, to tell what changed when it is next worked out. */
    boolean remembers(UUID mapId) {
        return sent.containsKey(mapId);
    }

    private void send(UUID mapId) {
        GameMap map = maps.findById(mapId).orElse(null);
        if (map == null) {
            sent.remove(mapId);
            return;
        }
        // The light is worked out once; only the players' is cut short at what they know.
        Shone shone = shone(map);
        Sent now = new Sent(glows(shone, FogContext.disabled()), glows(shone, fog.context(mapId)));
        Sent before = now.gm().isEmpty() && now.players().isEmpty() ? sent.remove(mapId) : sent.put(mapId, now);
        if (before == null) {
            before = new Sent(List.of(), List.of());
        }
        if (!now.equals(before)) {
            events.publishEvent(new FogChanged(map.getSessionId(), mapId,
                    now.gm().equals(before.gm()) ? null : BoardEvent.glowsUpdated(mapId, now.gm()),
                    now.players().equals(before.players()) ? null : BoardEvent.glowsUpdated(mapId, now.players())));
        }
    }
}
