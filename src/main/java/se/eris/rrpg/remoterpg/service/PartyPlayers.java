package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Whose the PCs in the parties of a travel map are. The players are told that and not which PCs they are: a character's
 * id would tell them which tokens on other maps are the same character, also on maps they were never shown.
 */
@Component
class PartyPlayers {

    /** How many characters a party lists at most before those that are gone are let go of. */
    static final int KEPT = 100;

    private final GameMapRepository maps;
    private final TravelMapRepository lands;
    private final TokenCache tokens;
    private final ApplicationEventPublisher publisher;

    PartyPlayers(GameMapRepository maps, TravelMapRepository lands, TokenCache tokens,
                 ApplicationEventPublisher publisher) {
        this.maps = maps;
        this.lands = lands;
        this.tokens = tokens;
        this.publisher = publisher;
    }

    /** The players of the campaign's PCs, by character; nothing is looked up while no PC has left the first party. */
    @NonNull Map<UUID, UUID> of(TravelMap land) {
        return isSplit(land) ? maps.findById(land.getMapId()).map(map -> owners(map.getSessionId())).orElse(Map.of())
                : Map.of();
    }

    private @NonNull Map<UUID, UUID> owners(UUID sessionId) {
        Map<UUID, UUID> players = new HashMap<>();
        pcs(sessionId).filter(token -> token.ownerParticipantId() != null)
                .forEach(token -> players.putIfAbsent(token.characterId(), token.ownerParticipantId()));
        return players;
    }

    /**
     * Before a command deletes PCs, puts them back or gives them to somebody else, in its transaction: what to run once
     * it has. That tells the players whose PCs are in the parties now, once the transaction commits, with one event for
     * each travel map where they learn something by it.
     */
    @NonNull Runnable news(UUID sessionId) {
        List<TravelMap> split = maps.findBySessionIdOrderBySortOrder(sessionId).stream().filter(GameMap::isTravel)
                .flatMap(map -> lands.findById(map.getId()).stream()).filter(PartyPlayers::isSplit).toList();
        if (split.isEmpty()) {
            return () -> {
            };
        }
        Map<UUID, UUID> before = owners(sessionId);
        List<TravelKnowledge> known = split.stream().map(land -> TravelKnowledge.ofParties(land, before)).toList();
        return () -> {
            Map<UUID, UUID> now = owners(sessionId);
            List<BoardEvent> events = new ArrayList<>();
            for (int i = 0; i < split.size(); i++) {
                TravelChange learned = TravelKnowledge.ofParties(split.get(i), now).since(known.get(i)).build();
                if (learned.parties() != null) {
                    events.add(BoardEvent.travelChanged(split.get(i).getMapId(), TravelChange.builder().build(),
                            learned));
                }
            }
            if (!events.isEmpty()) {
                publisher.publishEvent(new PartyPlayersChanged(sessionId, events));
            }
        };
    }

    /** The same for a command that touches these tokens alone: nothing when no PC is among them. */
    @NonNull Runnable news(UUID sessionId, Collection<Token> touched) {
        return touched.stream().anyMatch(token -> token.getType() == TokenType.PC) ? news(sessionId) : () -> {
        };
    }

    private static boolean isSplit(TravelMap land) {
        return land.getParties().stream().anyMatch(party -> !party.members().isEmpty());
    }

    /**
     * Has the parties that list more than {@code most} characters let go of those that are no PC of the campaign's any
     * more. Fewer are kept, as a PC that was deleted may be put back.
     */
    void letGo(TravelMap land, int most) {
        if (land.getParties().stream().allMatch(party -> party.members().size() <= most)) {
            return;
        }
        Set<UUID> there = maps.findById(land.getMapId()).stream().flatMap(map -> pcs(map.getSessionId()))
                .map(TokenDto::characterId).collect(Collectors.toSet());
        land.getParties().stream().filter(party -> party.members().size() > most).forEach(party ->
                land.put(party.withMembers(party.members().stream().filter(there::contains).toList())));
    }

    private @NonNull Stream<TokenDto> pcs(UUID sessionId) {
        return tokens.all(sessionId).stream().filter(token -> token.type() == TokenType.PC);
    }
}
