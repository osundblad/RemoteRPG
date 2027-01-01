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
 * What the players are told of who is in the parties of a travel map: whose the PCs are, and which of the map's own
 * tokens (see {@link PartyPeople}) are in which party. Not which characters they are: a character's id would tell them
 * which tokens on other maps are the same character, also on maps they were never shown.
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

    /**
     * Who may be in the parties of a travel map, by character.
     *
     * @param players the players of the campaign's PCs
     * @param shown   the map's own tokens in parties of the players' that the players see: the PCs, and the NPCs that the
     *                GM shows them. Never one in a party of NPCs, not even that there is one
     */
    record InParties(Map<UUID, UUID> players, Map<UUID, UUID> shown) {
        static final InParties NOBODY = new InParties(Map.of(), Map.of());
    }

    /** Who is in the parties; nothing is looked up while nobody is in another than the first, which lists nobody. */
    @NonNull InParties of(TravelMap land) {
        return isSplit(land) ? maps.findById(land.getMapId())
                .map(map -> new InParties(owners(map.getSessionId()), shown(map.getSessionId(), land)))
                .orElse(InParties.NOBODY) : InParties.NOBODY;
    }

    private @NonNull Map<UUID, UUID> shown(UUID sessionId, TravelMap land) {
        Map<UUID, UUID> shown = new HashMap<>();
        tokens.onMap(sessionId, land.getMapId()).stream()
                .filter(token -> (token.type() == TokenType.PC || token.revealed())
                        && land.partyOf(token.characterId()).ofPlayers())
                .forEach(token -> shown.putIfAbsent(token.characterId(), token.id()));
        return shown;
    }

    private @NonNull Map<UUID, UUID> owners(UUID sessionId) {
        Map<UUID, UUID> players = new HashMap<>();
        pcs(sessionId).filter(token -> token.ownerParticipantId() != null)
                .forEach(token -> players.putIfAbsent(token.characterId(), token.ownerParticipantId()));
        return players;
    }

    /**
     * Before a command deletes PCs, puts them back or gives them to somebody else, or does so to an NPC of a travel map
     * or shows it to the players, in its transaction: what to run once it has. That tells the players whose PCs are in the parties now, once the transaction commits, with one event for
     * each travel map where they learn something by it.
     */
    @NonNull Runnable news(UUID sessionId) {
        List<TravelMap> split = maps.findBySessionIdOrderBySortOrder(sessionId).stream().filter(GameMap::isTravel)
                .flatMap(map -> lands.findById(map.getId()).stream()).filter(PartyPlayers::isSplit).toList();
        if (split.isEmpty()) {
            return () -> {
            };
        }
        List<TravelKnowledge> known = split.stream().map(land -> TravelKnowledge.ofParties(land, of(land))).toList();
        return () -> {
            List<BoardEvent> events = new ArrayList<>();
            for (int i = 0; i < split.size(); i++) {
                if (maps.findById(split.get(i).getMapId()).isEmpty()) {
                    continue; // the map itself was deleted
                }
                TravelChange learned = TravelKnowledge.ofParties(split.get(i), of(split.get(i))).since(known.get(i))
                        .build();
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

    /** The same for a command that touches these tokens alone: nothing when they are NPCs of other maps. */
    @NonNull Runnable news(UUID sessionId, Collection<Token> touched) {
        return touched.stream().anyMatch(token -> token.getType() == TokenType.PC
                || maps.findById(token.getMapId()).filter(GameMap::isTravel).isPresent()) ? news(sessionId) : () -> {
        };
    }

    private static boolean isSplit(TravelMap land) {
        return land.getParties().stream().anyMatch(party -> !party.members().isEmpty());
    }

    /**
     * Has the parties that list more than {@code most} characters let go of those that are neither a PC of the
     * campaign's nor on the map any more. Fewer are kept, as one that was deleted may be put back.
     */
    void letGo(TravelMap land, int most) {
        if (land.getParties().stream().allMatch(party -> party.members().size() <= most)) {
            return;
        }
        Set<UUID> there = maps.findById(land.getMapId()).stream().flatMap(map -> Stream.concat(
                        pcs(map.getSessionId()), tokens.onMap(map.getSessionId(), map.getId()).stream()))
                .map(TokenDto::characterId).collect(Collectors.toSet());
        land.getParties().stream().filter(party -> party.members().size() > most).forEach(party ->
                land.put(party.withMembers(party.members().stream().filter(there::contains).toList())));
    }

    /** Closes the eyes of those of the map's tokens that are in a party of NPCs, where the players know of nobody. */
    void hideAmongNpcs(GameMap map, Collection<Token> tokens) {
        tokens.stream().filter(token -> isAmongNpcs(map, token)).forEach(token -> token.setRevealed(false));
    }

    /** Whether the token is an NPC in a party of NPCs on the map. */
    boolean isAmongNpcs(GameMap map, Token token) {
        return map.isTravel() && token.getType() == TokenType.NPC && lands.findById(map.getId())
                .filter(land -> !land.partyOf(token.getCharacterId()).ofPlayers()).isPresent();
    }

    private @NonNull Stream<TokenDto> pcs(UUID sessionId) {
        return tokens.all(sessionId).stream().filter(token -> token.type() == TokenType.PC);
    }
}
