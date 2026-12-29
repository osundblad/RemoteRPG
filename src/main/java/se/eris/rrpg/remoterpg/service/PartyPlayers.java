package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;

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

    private final GameMapRepository maps;
    private final TokenCache tokens;

    PartyPlayers(GameMapRepository maps, TokenCache tokens) {
        this.maps = maps;
        this.tokens = tokens;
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

    /** Has the parties let go of the characters that are no PC of the campaign's any more. */
    void letGo(TravelMap land) {
        if (land.getParties().stream().allMatch(party -> party.members().isEmpty())) {
            return;
        }
        Set<UUID> there = pcs(land).stream().map(TokenDto::characterId).collect(Collectors.toSet());
        land.getParties().stream().filter(party -> !there.containsAll(party.members())).forEach(party ->
                land.put(party.withMembers(party.members().stream().filter(there::contains).toList())));
    }

    private @NonNull List<TokenDto> pcs(TravelMap land) {
        return maps.findById(land.getMapId()).map(map -> tokens.all(map.getSessionId())).orElse(List.of()).stream()
                .filter(token -> token.type() == TokenType.PC).toList();
    }
}
