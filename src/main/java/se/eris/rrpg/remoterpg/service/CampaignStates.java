package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.repository.CampaignStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/** The campaign's list of PC/NPC states: the defaults a new campaign starts with, and the GM's edits. */
@Service
@Transactional
public class CampaignStates {

    /** The built-in state icons; the client draws them. */
    public static final Set<String> ICONS = Set.of(
            "stunned", "prone", "blind", "paralyzed", "dead", "poisoned", "asleep", "invisible", "bleeding",
            "charmed", "frightened", "burning", "restrained", "blessed", "deafened", "grappled", "concentrating",
            "hidden", "disarmed", "off-balance");

    public static final int MAX_STATES = 24;
    public static final int MAX_NAME = 40;

    /** What a new campaign starts with. */
    public static final List<CampaignStateDto> DEFAULTS = List.of(
            new CampaignStateDto(null, "Stunned", "stunned", true, false),
            new CampaignStateDto(null, "Prone", "prone", true, true),
            new CampaignStateDto(null, "Blind", "blind", true, true),
            new CampaignStateDto(null, "Paralyzed", "paralyzed", true, false),
            new CampaignStateDto(null, "Disarmed", "disarmed", true, true),
            new CampaignStateDto(null, "Off balance", "off-balance", true, true),
            new CampaignStateDto(null, "Dead", "dead", false, false));

    /** The icons of the default states that keep a PC/NPC from acting, for archives made before states had that. */
    public static final Set<String> NO_ACTION_ICONS = Set.of("stunned", "paralyzed", "dead");

    private final CampaignStateRepository states;
    private final GameMapRepository maps;
    private final TokenRepository tokens;
    /** The campaign's tokens as last saved, and their characters' descriptions. */
    private final TokenCache tokenCache;

    public CampaignStates(CampaignStateRepository states, GameMapRepository maps, TokenRepository tokens,
            TokenCache tokenCache) {
        this.tokenCache = tokenCache;
        this.states = states;
        this.maps = maps;
        this.tokens = tokens;
    }

    /** Gives a new campaign the default states. */
    public void addDefaults(UUID sessionId) {
        addAll(sessionId, DEFAULTS);
    }

    /** Adds states to a new (e.g. imported) campaign, after checking them like an edit; returns them by name. */
    public Map<String, CampaignState> addAll(UUID sessionId, List<CampaignStateDto> list) {
        validate(list);
        List<CampaignState> saved = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            CampaignStateDto s = list.get(i);
            saved.add(states.save(
                    new CampaignState(sessionId, s.name().trim(), s.icon(), s.hasDuration(), s.mayAct(), i)));
        }
        return saved.stream().collect(Collectors.toMap(CampaignState::getName, Function.identity()));
    }

    @Transactional(readOnly = true)
    public List<CampaignStateDto> list(UUID sessionId) {
        return states.findBySessionIdOrderBySortOrder(sessionId).stream().map(CampaignStateDto::from).toList();
    }

    /**
     * Replaces the campaign's list (GM). States left out are taken off every token first; a state that can no longer
     * last turns lasts until cleared on the tokens in it, and on maps with turns and states the tokens in a state that
     * no longer lets them act are marked as having acted. Returns the new list, then a token update per changed token.
     */
    public List<BoardEvent> update(ParticipantPrincipal actor, UUID sessionId, UpdateCampaignStatesRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null || request.states() == null) {
            throw Errors.badRequest("States are required");
        }
        List<CampaignStateDto> list = request.states();
        validate(list);
        Map<UUID, CampaignState> existing = states.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(CampaignState::getId, Function.identity()));
        Set<UUID> kept = new HashSet<>();
        Set<UUID> untimed = new HashSet<>();
        Set<UUID> stopped = new HashSet<>();
        List<CampaignState> saved = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            CampaignStateDto s = list.get(i);
            CampaignState state;
            if (s.id() == null) {
                state = new CampaignState(sessionId, s.name().trim(), s.icon(), s.hasDuration(), s.mayAct(), i);
            } else {
                state = existing.get(s.id());
                if (state == null || !kept.add(s.id())) {
                    throw Errors.badRequest("Unknown state");
                }
                if (state.isHasDuration() && !s.hasDuration()) {
                    untimed.add(state.getId());
                }
                if (state.isMayAct() && !s.mayAct()) {
                    stopped.add(state.getId());
                }
                state.setName(s.name().trim());
                state.setIcon(s.icon());
                state.setHasDuration(s.hasDuration());
                state.setMayAct(s.mayAct());
                state.setSortOrder(i);
            }
            saved.add(state);
        }
        Set<UUID> removed = new HashSet<>(existing.keySet());
        removed.removeAll(kept);

        List<BoardEvent> events = new ArrayList<>();
        if (!removed.isEmpty() || !untimed.isEmpty() || !stopped.isEmpty()) {
            for (var map : maps.findBySessionIdOrderBySortOrder(sessionId)) {
                boolean acting = map.isTurnsEnabled() && map.isStatesEnabled();
                for (Token token : tokens.findByMapIdForUpdate(map.getId())) {
                    boolean changed = token.getStates().removeIf(s -> removed.contains(s.getStateId()));
                    for (TokenState s : token.getStates()) {
                        if (untimed.contains(s.getStateId()) && s.getTurnsLeft() != null) {
                            s.setTurnsLeft(null);
                            changed = true;
                        }
                    }
                    if (acting && !token.isActed()
                            && token.getStates().stream().anyMatch(s -> stopped.contains(s.getStateId()))) {
                        token.setActed(true);
                        changed = true;
                    }
                    if (changed) {
                        events.add(BoardEvent.tokenUpdated(map.getId(), tokenCache.dto(tokens.save(token))));
                    }
                }
            }
            tokens.flush();
        }
        states.deleteAllById(removed);
        tokenCache.changed(sessionId); // the states' rows on tokens go by the database's cascade
        states.saveAll(saved);
        events.addFirst(BoardEvent.statesChanged(saved.stream().map(CampaignStateDto::from).toList()));
        return events;
    }

    private static void validate(List<CampaignStateDto> list) {
        if (list.size() > MAX_STATES) {
            throw Errors.badRequest("A campaign can have at most " + MAX_STATES + " states");
        }
        Set<String> names = new HashSet<>();
        for (CampaignStateDto s : list) {
            if (s == null || s.name() == null || s.name().isBlank()) {
                throw Errors.badRequest("Every state needs a name");
            }
            String name = s.name().trim();
            if (name.length() > MAX_NAME) {
                throw Errors.badRequest("State names can be at most " + MAX_NAME + " characters");
            }
            if (!names.add(name.toLowerCase(Locale.ROOT))) {
                throw Errors.badRequest("There are two states called " + name);
            }
            if (s.icon() == null || !ICONS.contains(s.icon())) {
                throw Errors.badRequest("Unknown state icon");
            }
        }
    }
}
