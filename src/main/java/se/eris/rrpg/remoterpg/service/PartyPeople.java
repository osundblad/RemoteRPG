package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddToPartyCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.BringToPartyCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * The PCs and NPCs the GM keeps in the parties of a travel map, rather than only on the maps they stand on. Each is a
 * token of the travel map, which stands nowhere on it: the same character as its tokens on other maps, with the same
 * sheet and hit points, which it keeps when it is on no other map. Which party it is in is the party's to say, as of
 * every PC ({@link TravelParties}); one in no other is in the first. What a token is called and looks like, whose it is,
 * and that it is deleted, is changed as on any map ({@link TokenCommands}).
 */
@Service
@Transactional
public class PartyPeople {

    private final BoardAccess access;
    private final TokenCommands commands;
    private final TokenRepository tokens;
    private final TokenCache tokenCache;
    private final TravelParties parties;
    private final MapRoom room;

    public PartyPeople(BoardAccess access, TokenCommands commands, TokenRepository tokens, TokenCache tokenCache,
                       TravelParties parties, MapRoom room) {
        this.access = access;
        this.commands = commands;
        this.tokens = tokens;
        this.tokenCache = tokenCache;
        this.parties = parties;
        this.room = room;
    }

    /** GM only: a new PC or NPC in a party, with the sheet given. An NPC is hidden from the players, as every new one. */
    public @NonNull List<BoardEvent> add(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                         AddToPartyCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        if (cmd.token() == null || cmd.token().type() == null) {
            throw Errors.badRequest("Token type is required");
        }
        boolean controlled = cmd.token().type() == TokenType.PC && cmd.token().ownerParticipantId() != null;
        parties.requireFits(map, cmd.partyId(), List.of(cmd.token().type()), controlled ? 0 : 1);
        room.requireTokenRoom(mapId, 1);
        return parties.arrive(map, cmd.partyId(), () -> List.of(commands.create(actor, map, cmd.token())));
    }

    /**
     * GM only: PCs and NPCs of other maps are in the party too, NPCs hidden from the players. One that is kept in a party
     * of the map already stays in that.
     */
    public @NonNull List<BoardEvent> bring(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                           BringToPartyCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        List<UUID> ids = cmd.tokenIds() == null ? List.of() : cmd.tokenIds();
        if (ids.size() > BoardValidation.MAX_TOKENS_PER_MAP) {
            throw Errors.badRequest("Too many tokens");
        }
        if (ids.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("Token id is required");
        }
        Set<UUID> present = tokenCache.onMap(sessionId, mapId).stream().map(TokenDto::characterId)
                .collect(Collectors.toCollection(HashSet::new));
        List<Token> sources = tokens.findAllById(ids).stream()
                .filter(token -> token.getSessionId().equals(sessionId))
                .sorted(Comparator.comparingInt(token -> ids.indexOf(token.getId())))
                .filter(token -> present.add(token.getCharacterId()))
                .toList();
        parties.requireFits(map, cmd.partyId(), sources.stream().map(Token::getType).toList(),
                sources.stream().filter(token -> token.getOwnerParticipantId() == null).count());
        room.requireTokenRoom(mapId, sources.size());
        return sources.isEmpty() ? List.of() : parties.arrive(map, cmd.partyId(), () -> sources.stream()
                .map(source -> tokens.save(TokenCommands.copyOf(source, mapId, 0, 0))).toList());
    }
}
