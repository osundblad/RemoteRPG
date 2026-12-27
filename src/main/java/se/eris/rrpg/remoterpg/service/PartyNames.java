package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;

import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * What the PCs of a roll or a rest are called in the Dice log, which everybody in the campaign reads. They may stand on
 * a map the players were never shown: the map itself, or, for the party of a travel map, any map with PCs of theirs
 * ({@link TokenCache#pcsOn}). A PC that stands only there is called by its player ("Alice's PC", or "A PC" without
 * one), without its token's id, as nobody has been told more.
 */
@Component
class PartyNames {

    private final TokenCache tokens;
    private final GameMapRepository maps;
    private final ParticipantRepository participants;

    PartyNames(TokenCache tokens, GameMapRepository maps, ParticipantRepository participants) {
        this.tokens = tokens;
        this.maps = maps;
        this.participants = participants;
    }

    /** The PCs, rolled for or rested on the map, as the log has them, by name and with no results yet. */
    @NonNull List<RollDto.PcRoll> inLog(GameMap map, List<TokenDto> pcs) {
        if (!map.isTravel() && map.isRevealed()) {
            return pcs.stream().map(PartyNames::asItIs).toList();
        }
        Map<UUID, TokenDto> shown = new HashMap<>();
        maps.findBySessionIdOrderBySortOrder(map.getSessionId()).stream().filter(GameMap::isRevealed)
                .flatMap(other -> tokens.onMap(map.getSessionId(), other.getId()).stream())
                .filter(token -> token.type() == TokenType.PC)
                .forEach(token -> shown.putIfAbsent(token.characterId(), token));
        // A character with several tokens on a map is rolled for once for each: the id tells the lines apart
        Set<UUID> named = new HashSet<>();
        return pcs.stream()
                .map(pc -> shown.containsKey(pc.characterId()) ? asItIs(shown.get(pc.characterId())) : byItsPlayer(pc))
                .map(pc -> named.add(pc.tokenId()) ? pc
                        : new RollDto.PcRoll(UUID.randomUUID(), pc.name(), pc.results()))
                .sorted(Comparator.comparing(RollDto.PcRoll::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    private static RollDto.PcRoll asItIs(TokenDto pc) {
        return new RollDto.PcRoll(pc.id(), pc.label(), List.of());
    }

    private RollDto.PcRoll byItsPlayer(TokenDto pc) {
        String name = Optional.ofNullable(pc.ownerParticipantId()).flatMap(participants::findById)
                .map(Participant::getDisplayName).map(player -> player + "'s PC").orElse("A PC");
        return new RollDto.PcRoll(UUID.randomUUID(), name, List.of());
    }
}
