package se.eris.rrpg.remoterpg.service;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FogDto;
import se.eris.rrpg.remoterpg.dto.FogUpdate;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.fog.FogGrid;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.fog.Visibility;
import se.eris.rrpg.remoterpg.repository.FogStateRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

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
    public static final int GRID = 70;

    private final GameSessionRepository sessions;
    private final FogStateRepository states;
    private final WallRepository walls;
    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final ApplicationEventPublisher events;

    /** What players currently know, per session. Rebuilt from the database after every committed change. */
    private final ConcurrentMap<UUID, FogContext> cache = new ConcurrentHashMap<>();

    public FogService(GameSessionRepository sessions, FogStateRepository states, WallRepository walls,
                      TokenRepository tokens, StrokeRepository strokes, ApplicationEventPublisher events) {
        this.sessions = sessions;
        this.states = states;
        this.walls = walls;
        this.tokens = tokens;
        this.strokes = strokes;
        this.events = events;
    }

    /** The committed fog state of a session as the players see it. */
    @Transactional(readOnly = true)
    public FogContext context(UUID sessionId) {
        FogContext cached = cache.get(sessionId);
        if (cached != null) {
            return cached;
        }
        FogContext loaded = sessions.findById(sessionId).map(this::load).orElse(FogContext.disabled());
        cache.put(sessionId, loaded);
        return loaded;
    }

    @Order(1)
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void invalidate(FogChanged changed) {
        cache.remove(changed.sessionId());
    }

    /** Recalculates when the game master enabled automatic mode and fog is on. Called after PCs, vision or walls change. */
    public void autoRecalculate(UUID sessionId) {
        sessions.findById(sessionId)
                .filter(session -> session.isFogEnabled() && session.isAutoRecalculateFog())
                .ifPresent(session -> recalculate(session, context(sessionId)));
    }

    /** The GM's "recalculate" button. */
    public void recalculateNow(UUID sessionId) {
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        if (!session.isFogEnabled()) {
            throw Errors.badRequest("Fog of war is not enabled");
        }
        recalculate(session, context(sessionId));
    }

    /**
     * Reacts to changed rules. {@code before} is what the players saw before the change, captured by the caller
     * before it modified the session.
     */
    public void onSettingsChanged(GameSession session, FogContext before, boolean wasFog, boolean wasAuto) {
        UUID id = session.getId();
        boolean fog = session.isFogEnabled();
        if (fog && (!wasFog || (session.isAutoRecalculateFog() && !wasAuto))) {
            recalculate(session, before);
        } else if (!fog && wasFog) {
            // Everything is revealed again.
            FogUpdate update = diff(id, before, FogContext.disabled(), null);
            events.publishEvent(new FogChanged(id, BoardEvent.fogUpdated(FogUpdate.stateOnly(null)),
                    BoardEvent.fogUpdated(update)));
        } else {
            events.publishEvent(new FogChanged(id, null, null));
        }
    }

    /** A new map has a new size, so the old bitmaps are meaningless: forget them and start over. */
    public void onMapChanged(GameSession session, FogContext before) {
        states.findById(session.getId()).ifPresent(states::delete);
        states.flush();
        if (session.isFogEnabled()) {
            recalculate(session, before);
        } else {
            events.publishEvent(new FogChanged(session.getId(), null, null));
        }
    }

    // ---- the calculation ----

    private void recalculate(GameSession session, FogContext before) {
        UUID id = session.getId();
        int width = session.getWorldWidth();
        int height = session.getWorldHeight();

        // Lock the row so two simultaneous recalculations cannot overwrite each other's explored cells.
        FogState state = states.lockBySessionId(id).orElse(null);
        FogGrid explored = state == null ? FogGrid.empty(width, height)
                : FogGrid.fromBytes(width, height, state.getExplored());
        FogGrid visible = FogGrid.empty(width, height);

        List<Segment> blockers = walls.findBySessionIdOrderByCreatedAt(id).stream()
                .filter(Wall::blocksVision)
                .map(Wall::segment)
                .toList();
        for (Token token : tokens.findBySessionIdOrderByCreatedAt(id)) {
            if (token.getType() == TokenType.PC && token.getVisionRadius() > 0) {
                double radius = (double) token.getVisionRadius() * GRID;
                double[] polygon = Visibility.polygon(token.getX(), token.getY(), radius, blockers);
                visible.addPolygon(polygon, token.getX(), token.getY(), radius);
            }
        }
        explored.or(visible);

        if (state == null) {
            states.save(new FogState(id, visible.toBytes(), explored.toBytes()));
        } else {
            state.setVisible(visible.toBytes());
            state.setExplored(explored.toBytes());
            state.setUpdatedAt(Instant.now());
        }

        FogContext after = new FogContext(true, visible, explored);
        FogDto dto = after.toDto();
        events.publishEvent(new FogChanged(id, BoardEvent.fogUpdated(FogUpdate.stateOnly(dto)),
                BoardEvent.fogUpdated(diff(id, before, after, dto))));
    }

    /** Which tokens, drawings and doors the players gain or lose when going from one state to the other. */
    private FogUpdate diff(UUID sessionId, FogContext before, FogContext after, FogDto dto) {
        List<TokenDto> revealedTokens = new ArrayList<>();
        List<UUID> hiddenTokens = new ArrayList<>();
        for (Token token : tokens.findBySessionIdOrderByCreatedAt(sessionId)) {
            boolean was = before.tokenVisible(token.getType(), token.getX(), token.getY());
            boolean is = after.tokenVisible(token.getType(), token.getX(), token.getY());
            if (!was && is) {
                revealedTokens.add(TokenDto.from(token));
            } else if (was && !is) {
                hiddenTokens.add(token.getId());
            }
        }
        List<StrokeDto> revealedStrokes = new ArrayList<>();
        List<UUID> hiddenStrokes = new ArrayList<>();
        for (Stroke stroke : strokes.findBySessionIdOrderByCreatedAt(sessionId)) {
            StrokeDto dtoStroke = StrokeDto.from(stroke);
            boolean was = before.strokeVisible(dtoStroke.points());
            boolean is = after.strokeVisible(dtoStroke.points());
            if (!was && is) {
                revealedStrokes.add(dtoStroke);
            } else if (was && !is) {
                hiddenStrokes.add(stroke.getId());
            }
        }
        List<WallDto> revealedDoors = new ArrayList<>();
        List<UUID> hiddenDoors = new ArrayList<>();
        for (Wall wall : walls.findBySessionIdOrderByCreatedAt(sessionId)) {
            boolean was = before.doorVisible(wall.getKind(), wall.getX1(), wall.getY1(), wall.getX2(), wall.getY2());
            boolean is = after.doorVisible(wall.getKind(), wall.getX1(), wall.getY1(), wall.getX2(), wall.getY2());
            if (!was && is) {
                revealedDoors.add(WallDto.from(wall));
            } else if (was && !is) {
                hiddenDoors.add(wall.getId());
            }
        }
        return new FogUpdate(dto, revealedTokens, hiddenTokens, revealedStrokes, hiddenStrokes, revealedDoors,
                hiddenDoors);
    }

    private FogContext load(GameSession session) {
        if (!session.isFogEnabled()) {
            return FogContext.disabled();
        }
        int width = session.getWorldWidth();
        int height = session.getWorldHeight();
        return states.findById(session.getId())
                .map(state -> new FogContext(true, FogGrid.fromBytes(width, height, state.getVisible()),
                        FogGrid.fromBytes(width, height, state.getExplored())))
                .orElseGet(() -> new FogContext(true, FogGrid.empty(width, height), FogGrid.empty(width, height)));
    }
}
