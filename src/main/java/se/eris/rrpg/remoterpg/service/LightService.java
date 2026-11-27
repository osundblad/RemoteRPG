package se.eris.rrpg.remoterpg.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.GlowDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.fog.FogCalculator;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.Lamp;
import se.eris.rrpg.remoterpg.fog.Reach;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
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

    private static final Logger LOG = LoggerFactory.getLogger(LightService.class);

    private final GameMapRepository maps;
    private final FogService fog;
    private final BoardCaches caches;
    private final ApplicationEventPublisher events;
    /** The changes to send, one map at a time and merged. */
    private final CoalescingRunner<UUID> updates;
    private final ConcurrentHashMap<UUID, Sent> sent = new ConcurrentHashMap<>();

    public LightService(GameMapRepository maps, FogService fog, BoardCaches caches, ApplicationEventPublisher events,
                        PlatformTransactionManager transactions, @Qualifier("fogExecutor") Executor fogExecutor) {
        this.maps = maps;
        this.fog = fog;
        this.caches = caches;
        this.events = events;
        TransactionTemplate reading = new TransactionTemplate(transactions);
        reading.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        reading.setReadOnly(true);
        this.updates = new CoalescingRunner<>(fogExecutor, mapId -> {
            try {
                reading.executeWithoutResult(_ -> send(mapId));
            } catch (RuntimeException e) {
                LOG.warn("Working out the light on map {} failed", mapId, e);
            }
        });
    }

    /** The lights that are lit: of the objects that shine, hidden or not, and those that tokens carry. */
    static List<Shining> lit(List<MapObjectDto> objects, List<TokenDto> tokens) {
        List<Shining> lit = new ArrayList<>();
        objects.forEach(o -> add(lit, o.light(), o.x(), o.y()));
        tokens.forEach(t -> add(lit, t.light(), t.x(), t.y()));
        return lit;
    }

    private static void add(List<Shining> lit, Light light, double x, double y) {
        if (light != null && light.lit()) {
            lit.add(new Shining(new Lamp(x, y, light.range() * SQUARE, light.shadows()), light));
        }
    }

    /** Where the map's lights shine, as far as {@code known} lets the players know; all of it for a disabled fog. */
    public List<GlowDto> glows(GameMap map, FogContext known) {
        return glows(shine(map), known);
    }

    /** The lights that are lit on a map and the polygon each shines on, in the same order. */
    private record Shone(List<Shining> lit, List<double[]> polygons) {

        private static final Shone NONE = new Shone(List.of(), List.of());
    }

    /** Where the map's lights shine, worked out once for everybody who is told; none where nothing is drawn. */
    private Shone shine(GameMap map) {
        // Nothing is drawn over a picture that has its light painted in.
        if (!map.isDark() || map.isBakedLighting()) {
            return Shone.NONE;
        }
        UUID sessionId = map.getSessionId();
        List<MapObjectDto> objects = caches.objects().onMap(sessionId, map.getId());
        List<Shining> lit = lit(objects, caches.tokens().onMap(sessionId, map.getId()));
        if (lit.isEmpty()) {
            return Shone.NONE;
        }
        return new Shone(lit, FogCalculator.shine(caches.walls().onMap(sessionId, map.getId()), objects,
                lit.stream().map(Shining::lamp).toList()));
    }

    /** The glows of what shines, cut short where {@code known} lets the players know no further. */
    private static List<GlowDto> glows(Shone shone, FogContext known) {
        List<Shining> lit = shone.lit();
        List<double[]> polygons = shone.polygons();
        List<GlowDto> glows = new ArrayList<>();
        for (int i = 0; i < lit.size(); i++) {
            Lamp lamp = lit.get(i).lamp();
            Light light = lit.get(i).light();
            double[] polygon = known.enabled()
                    ? Reach.cut(polygons.get(i), lamp.x(), lamp.y(), lamp.radius(), known.explored())
                    : polygons.get(i);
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

    private void send(UUID mapId) {
        GameMap map = maps.findById(mapId).orElse(null);
        if (map == null) {
            sent.remove(mapId);
            return;
        }
        // The light is worked out once; only the players' is cut short at what they know.
        Shone shone = shine(map);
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
