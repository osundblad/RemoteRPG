package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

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
        if (land.getParties().stream().allMatch(party -> party.members().isEmpty())) {
            return Map.of();
        }
        Map<UUID, UUID> players = new HashMap<>();
        pcs(land).stream().filter(token -> token.ownerParticipantId() != null)
                .forEach(token -> players.putIfAbsent(token.characterId(), token.ownerParticipantId()));
        return players;
    }

    /**
     * In the transaction that deletes a PC, puts it back or gives it to somebody else, after that: the boards are sent
     * the parties it is in as they are now, once the transaction commits.
     */
    void changed(UUID sessionId, UUID characterId) {
        List<BoardEvent> events = maps.findBySessionIdOrderBySortOrder(sessionId).stream().filter(GameMap::isTravel)
                .flatMap(map -> lands.findById(map.getId()).stream())
                .flatMap(land -> land.getParties().stream().filter(party -> party.members().contains(characterId))
                        .map(party -> event(land, party)))
                .toList();
        if (!events.isEmpty()) {
            publisher.publishEvent(new PartyPlayersChanged(sessionId, events));
        }
    }

    private @NonNull BoardEvent event(TravelMap land, TravelParty party) {
        return BoardEvent.travelChanged(land.getMapId(),
                TravelChange.builder().parties(List.of(TravelPartyDto.from(party))).build(),
                TravelChange.builder().parties(List.of(TravelPartyDto.forPlayers(party, of(land)))).build());
    }

    /**
     * Has the parties that list more than {@code most} characters let go of those that are no PC of the campaign's any
     * more. Fewer are kept, as a PC that was deleted may be put back.
     */
    void letGo(TravelMap land, int most) {
        if (land.getParties().stream().allMatch(party -> party.members().size() <= most)) {
            return;
        }
        Set<UUID> there = pcs(land).stream().map(TokenDto::characterId).collect(Collectors.toSet());
        land.getParties().stream().filter(party -> party.members().size() > most).forEach(party ->
                land.put(party.withMembers(party.members().stream().filter(there::contains).toList())));
    }

    private @NonNull List<TokenDto> pcs(TravelMap land) {
        return maps.findById(land.getMapId()).map(map -> tokens.all(map.getSessionId())).orElse(List.of()).stream()
                .filter(token -> token.type() == TokenType.PC).toList();
    }
}
