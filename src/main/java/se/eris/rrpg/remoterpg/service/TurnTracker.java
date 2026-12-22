package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.StateEndedDto;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.repository.CampaignStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiPredicate;
import java.util.function.Predicate;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Turns and states on a map: the turn order, who has acted, and the states on tokens counting down.
 */
@Service
@Transactional
public class TurnTracker {

    private final BoardAccess access;
    private final TokenRepository tokens;
    private final GameMapRepository maps;
    private final CampaignStateRepository campaignStates;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    /** The in-game time, which a turn moves on by the campaign's turn length. */
    private final TimeKeeper time;
    /** What the players see of a map, and so which entries of its fight they may name. */
    private final FogService fog;

    public TurnTracker(BoardAccess access, TokenRepository tokens, GameMapRepository maps,
                       CampaignStateRepository campaignStates, TokenCache tokenCache, TimeKeeper time,
                       FogService fog) {
        this.fog = fog;
        this.tokenCache = tokenCache;
        this.time = time;
        this.access = access;
        this.tokens = tokens;
        this.maps = maps;
        this.campaignStates = campaignStates;
    }

    /**
     * Turns turn tracking on or off (GM). Turning it on starts at Turn 1 with nobody having acted, except those in a
     * state that keeps them from acting.
     */
    public List<BoardEvent> setTurnsEnabled(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TurnsCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null) {
            throw Errors.badRequest("Turns setting is required");
        }
        if (cmd.enabled() == map.isTurnsEnabled()) {
            return List.of(BoardEvent.mapUpdated(MapDto.from(map)));
        }
        if (map.getCombat() != null) {
            throw Errors.badRequest("A fight is going on on this map: end it first");
        }
        map.setTurnsEnabled(cmd.enabled());
        List<BoardEvent> events = new ArrayList<>();
        if (cmd.enabled()) {
            map.setTurn(1);
            events.addAll(resetActed(map));
        }
        events.addFirst(BoardEvent.mapUpdated(MapDto.from(maps.save(map))));
        return events;
    }

    /**
     * The New turn button (GM): the counter moves on by one, the states that last turns count down, and nobody has
     * acted any more, except those still in a state that keeps them from acting. The in-game time moves on by the
     * campaign's turn length, when it has one. On a map whose states are off the
     * tokens keep their states as they are, neither counted down nor cleared (see {@link #setStatesEnabled}).
     */
    public List<BoardEvent> nextTurn(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        GameMap map = turnsMap(access.gmMap(actor, sessionId, mapId));
        if (map.getCombat() != null) {
            throw Errors.badRequest("A fight is going on on this map: New round counts its rounds");
        }
        List<StateEndedDto> ended = new ArrayList<>();
        List<BoardEvent> events = countOn(map, (_, _) -> true, ended);
        if (!ended.isEmpty()) {
            events.add(BoardEvent.statesEnded(mapId, ended));
        }
        events.addAll(time.turnPassed(sessionId));
        return events;
    }

    /**
     * The map's next turn, or a fight's next round: the counter moves on by one, the states that last turns and that
     * {@code counts} now count down (those that run out go in {@code ended}), and nobody has acted any more, except
     * those still in a state that keeps them from acting. The map's update comes first, then the tokens that changed.
     */
    List<BoardEvent> countOn(GameMap map, BiPredicate<Token, TokenState> counts, List<StateEndedDto> ended) {
        if (map.getTurn() >= MAX_TURN) {
            throw Errors.badRequest("Turn must be between 1 and " + MAX_TURN);
        }
        map.setTurn(map.getTurn() + 1);
        List<BoardEvent> events = new ArrayList<>();
        UUID mapId = map.getId();
        events.add(BoardEvent.mapUpdated(MapDto.from(maps.save(map))));
        Set<UUID> noAction = noActionStates(map);
        for (Token token : tokens.findByMapIdOrderByCreatedAt(mapId)) {
            boolean wasActed = token.isActed();
            boolean changed = map.isStatesEnabled() && countDown(token, state -> counts.test(token, state), ended);
            token.setActed(heldBack(token, noAction));
            if (changed || token.isActed() != wasActed) {
                events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token))));
            }
        }
        return events;
    }

    /**
     * One turn less for each of the token's states that lasts turns and {@code counts} now; those that run out are
     * cleared, and go in {@code ended}. Whether any changed.
     */
    static boolean countDown(Token token, Predicate<TokenState> counts, List<StateEndedDto> ended) {
        boolean changed = false;
        for (Iterator<TokenState> it = token.getStates().iterator(); it.hasNext(); ) {
            TokenState state = it.next();
            if (state.getTurnsLeft() != null && counts.test(state)) {
                changed = true;
                if (state.getTurnsLeft() <= 1) {
                    it.remove();
                    ended.add(StateEndedDto.of(token, state.getStateId()));
                } else {
                    state.setTurnsLeft(state.getTurnsLeft() - 1);
                }
            }
        }
        return changed;
    }

    /** Corrects the turn counter (GM); who has acted is left alone. */
    public BoardEvent setTurn(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetTurnCommand cmd) {
        GameMap map = turnsMap(access.gmMap(actor, sessionId, mapId));
        if (cmd == null) {
            throw Errors.badRequest("Turn is required");
        }
        requireTurn(cmd.turn());
        map.setTurn(cmd.turn());
        return BoardEvent.mapUpdated(MapDto.from(maps.save(map)));
    }

    /** Marks a PC or NPC as having acted this turn, or not. The GM marks any token, a player only those they control. */
    public BoardEvent setActed(ParticipantPrincipal actor, UUID sessionId, UUID mapId, @Nullable SetActedCommand cmd) {
        turnsMap(access.mapFor(actor, sessionId, mapId));
        Token token = token(mapId, cmd == null ? null : cmd.tokenId());
        if (!actor.isGm() && !BoardAccess.controls(actor, token)) {
            throw Errors.forbidden("You can only mark your own token");
        }
        token.setActed(cmd.acted());
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token)));
    }

    /**
     * Turns the PC/NPC states on a map on or off, and whether their turns left are for the GM only (GM). The tokens keep
     * their states while they are off. Showing or hiding the turns left resends the tokens that have any, so the
     * players get or lose them. Turning them on while turns are tracked marks those in a state that keeps them from
     * acting as having acted.
     */
    public List<BoardEvent> setStatesEnabled(ParticipantPrincipal actor, UUID sessionId, UUID mapId, StatesCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null || (cmd.enabled() == null && cmd.turnsGmOnly() == null)) {
            throw Errors.badRequest("States setting is required");
        }
        boolean switchedOn = Boolean.TRUE.equals(cmd.enabled()) && !map.isStatesEnabled();
        if (cmd.enabled() != null) {
            map.setStatesEnabled(cmd.enabled());
        }
        boolean turnsShownChanged = cmd.turnsGmOnly() != null && cmd.turnsGmOnly() != map.isStateTurnsGmOnly();
        if (cmd.turnsGmOnly() != null) {
            map.setStateTurnsGmOnly(cmd.turnsGmOnly());
        }
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.mapUpdated(MapDto.from(maps.save(map))));
        if (turnsShownChanged) {
            tokens.findByMapIdOrderByCreatedAt(mapId).stream()
                    .filter(t -> t.getStates().stream().anyMatch(s -> s.getTurnsLeft() != null))
                    .forEach(t -> events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(t))));
        }
        if (switchedOn && map.isTurnsEnabled()) {
            Set<UUID> noAction = noActionStates(map);
            for (Token token : tokens.findByMapIdOrderByCreatedAt(mapId)) {
                if (!token.isActed() && heldBack(token, noAction)) {
                    token.setActed(true);
                    events.removeIf(e -> e.token() != null && e.token().id().equals(token.getId()));
                    events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token))));
                }
            }
        }
        return events;
    }

    /**
     * Puts a PC or NPC in a campaign state or takes it out of it: the GM any, a player those they control. Setting a
     * state it is already in replaces its number of turns. Put in a state that keeps it from acting, on a map that
     * tracks turns, it is marked as having acted; taken out of it, it keeps the mark until the next turn. A state set
     * for a number of turns while the map's fight runs may count them down on the turns of one of its entries
     * ({@code turnOf}) rather than its own; a player names one the players know of.
     */
    public BoardEvent setTokenState(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetTokenStateCommand cmd) {
        GameMap map = access.mapFor(actor, sessionId, mapId);
        if (!map.isStatesEnabled()) {
            throw Errors.badRequest("States are not used on this map");
        }
        if (cmd == null || cmd.tokenId() == null || cmd.stateId() == null) {
            throw Errors.badRequest("Token and state are required");
        }
        Token token = token(mapId, cmd.tokenId());
        if (!actor.isGm() && !BoardAccess.controls(actor, token)) {
            throw Errors.forbidden("You can only change the states of your own token");
        }
        CampaignState state = campaignStates.findById(cmd.stateId())
                .filter(s -> s.getSessionId().equals(sessionId))
                .orElseThrow(() -> Errors.notFound("State not found"));
        token.getStates().removeIf(s -> s.getStateId().equals(state.getId()));
        if (cmd.on()) {
            if (cmd.turns() != null) {
                if (!state.isHasDuration()) {
                    throw Errors.badRequest(state.getName() + " cannot last a number of turns");
                }
                if (!map.isTurnsEnabled()) {
                    throw Errors.badRequest("Turns are not tracked on this map");
                }
                requireStateTurns(cmd.turns());
            }
            if (cmd.turnOf() != null) {
                if (cmd.turns() == null) {
                    throw Errors.badRequest("Only a state set for a number of turns counts them on another's turns");
                }
                if (map.getCombat() == null || map.getCombat().getStage() != Combat.Stage.RUNNING
                        || map.getCombat().entry(cmd.turnOf()).filter(e -> actor.isGm()
                        || fog.playersKnow(map, e, tokens.findByMapIdOrderByCreatedAt(mapId))).isEmpty()) {
                    throw Errors.badRequest("Its turns count on an entry of the fight going on");
                }
            }
            token.getStates().add(new TokenState(state.getId(), cmd.turns(), cmd.turnOf()));
            if (!state.isMayAct() && map.isTurnsEnabled()) {
                token.setActed(true);
            }
        }
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token)));
    }

    private static GameMap turnsMap(GameMap map) {
        if (!map.isTurnsEnabled()) {
            throw Errors.badRequest("Turns are not tracked on this map");
        }
        return map;
    }

    /**
     * Clears every acted mark on the map, except on those in a state that keeps them from acting, who get one; an update
     * for each token that changed.
     */
    List<BoardEvent> resetActed(GameMap map) {
        Set<UUID> noAction = noActionStates(map);
        List<BoardEvent> events = new ArrayList<>();
        for (Token token : tokens.findByMapIdOrderByCreatedAt(map.getId())) {
            boolean acted = heldBack(token, noAction);
            if (token.isActed() != acted) {
                token.setActed(acted);
                events.add(BoardEvent.tokenUpdated(map.getId(), tokenCache.dto(tokens.save(token))));
            }
        }
        return events;
    }

    /** The campaign's states, by id. */
    Map<UUID, CampaignState> statesById(GameMap map) {
        Map<UUID, CampaignState> byId = new HashMap<>();
        campaignStates.findBySessionIdOrderBySortOrder(map.getSessionId()).forEach(s -> byId.put(s.getId(), s));
        return byId;
    }

    /** The campaign's states that keep a PC/NPC from acting, if the map uses states (none otherwise). */
    @NonNull Set<UUID> noActionStates(GameMap map) {
        if (!map.isStatesEnabled()) {
            return Set.of();
        }
        return campaignStates.findBySessionIdOrderBySortOrder(map.getSessionId()).stream()
                .filter(s -> !s.isMayAct())
                .map(CampaignState::getId)
                .collect(Collectors.toSet());
    }

    /** Whether the token is in one of the states {@code noAction}, which keep it from acting. */
    static boolean heldBack(Token token, Set<UUID> noAction) {
        return token.getStates().stream().anyMatch(s -> noAction.contains(s.getStateId()));
    }

    /** The token on the map; 400 without an id, 404 when there is none. */
    private Token token(UUID mapId, UUID tokenId) {
        return requireOnMap(tokens, tokenId, mapId, "Token");
    }
}
