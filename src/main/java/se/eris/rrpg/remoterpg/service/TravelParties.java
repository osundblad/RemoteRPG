package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPartyKind;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.HidePartyCommand;
import se.eris.rrpg.remoterpg.dto.PartyLookCommand;
import se.eris.rrpg.remoterpg.dto.PartyMemberCommand;
import se.eris.rrpg.remoterpg.dto.PartyTimeCommand;
import se.eris.rrpg.remoterpg.dto.RemovePartyCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * The parties of the travel maps: which there are, whose PCs are in each, and how far each is behind the in-game time
 * (where they are is for {@link TravelMaps}). The in-game time is that of the party that has come furthest: what another
 * does takes the time it is behind first, and moves the in-game time only by what is left, which leaves the others
 * behind by as much. So one party at least is always up with the time, and a party alone always is.
 */
@Service
@Transactional
public class TravelParties {

    /** How many parties a map may have, those of NPCs too. */
    static final int MAX_PARTIES = 20;
    /** How many the GM may put in a party, besides the PCs that players control. */
    static final int MAX_IN_PARTY = 50;

    private final TravelMapRepository lands;
    private final BoardAccess access;
    private final TravelSuggestions suggestions;
    private final TokenCache tokens;
    private final TokenRepository tokenRows;
    private final TokenCommands tokenCommands;
    private final PartyPlayers players;
    private final Limits limits;
    /** What was deleted lately: a PC among it may come back to its party. */
    private final UndoStash undo;

    public TravelParties(TravelMapRepository lands, BoardAccess access, TravelSuggestions suggestions, TokenCache tokens,
                         PartyPlayers players, Limits limits, UndoStash undo, TokenRepository tokenRows,
                         TokenCommands tokenCommands) {
        this.tokenRows = tokenRows;
        this.tokenCommands = tokenCommands;
        this.undo = undo;
        this.lands = lands;
        this.access = access;
        this.suggestions = suggestions;
        this.tokens = tokens;
        this.players = players;
        this.limits = limits;
    }

    /**
     * GM only: adds a party, or puts one back as it was. The client gives the id, so it can select it at once. Those in
     * it leave the parties they were in. One that was deleted, and may be put back still, is in it once it is. In one of
     * NPCs are only NPCs the players do not see.
     */
    public @NonNull BoardEvent add(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelPartyDto wanted) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        if (wanted.id() == null) {
            throw Errors.badRequest("Party id is required");
        }
        if (land.party(wanted.id()) != null) {
            throw Errors.badRequest("Party already exists");
        }
        requireRoom(land.getParties().size() + 1);
        access.requireImageOrNone(sessionId, wanted.imageId());
        TravelParty party = checked(wanted, wanted.id(), wanted.imageId(), land.grid(map.getGridShape()).size());
        limits.requireLength(Limit.PARTY_NAME_LENGTH, "The party's name", party.name(), null);
        Set<UUID> fitting = fitting(map, party.ofPlayers());
        List<UUID> members = wanted.members() == null ? List.of()
                : wanted.members().stream().filter(fitting::contains).distinct().toList();
        Map<UUID, Token> here = here(mapId);
        requireRoomInParty(0, members.stream().map(here::get)
                .filter(token -> token != null && token.getOwnerParticipantId() == null).count());
        return change(land, () -> {
            members.forEach(character -> leave(land, character));
            land.put(party.withMembers(members));
        });
    }

    /** The characters that may be in a new party, those deleted that may be put back still too. */
    private @NonNull Set<UUID> fitting(GameMap map, boolean ofPlayers) {
        Predicate<Token> fits = token -> ofPlayers ? token.getType() == TokenType.PC || isOn(map, token)
                : token.getType() == TokenType.NPC && isOn(map, token);
        Set<UUID> fitting = new HashSet<>(undo.characters(map.getSessionId(), fits));
        here(map.getId()).values().forEach(token -> {
            if (fits.test(token) && (ofPlayers || !token.isRevealed())) {
                fitting.add(token.getCharacterId());
            } else { // as it is now, whatever was deleted of it before
                fitting.remove(token.getCharacterId());
            }
        });
        if (ofPlayers) {
            fitting.addAll(pcs(map));
        }
        return fitting;
    }

    private static boolean isOn(GameMap map, Token token) {
        return map.getId().equals(token.getMapId());
    }

    /**
     * GM only: takes a party off the map. Who is in one of the players' joins the first one, which is then as far on as
     * the two were; the NPCs in one of NPCs are deleted from the map with it, and their sheets when they are on no other.
     */
    public @NonNull List<BoardEvent> remove(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemovePartyCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelParty party = require(land, cmd.partyId());
        TravelParty first = land.party(null);
        if (party.equals(first)) {
            throw Errors.badRequest("The first party stays");
        }
        List<Token> gone = party.ofPlayers() ? List.of() : here(mapId).values().stream()
                .filter(token -> party.members().contains(token.getCharacterId())).toList();
        UndoStash.Deleted kept = gone.isEmpty() ? null
                : undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        List<UUID> cleared = suggestions.clear(mapId, party.id());
        List<BoardEvent> events = new ArrayList<>();
        BoardEvent changed = change(land, () -> {
            events.addAll(tokenCommands.deleteAll(map, gone, kept));
            land.removeParty(party.id());
            if (party.ofPlayers()) {
                land.put(first.withBehind(Math.min(first.behind(), party.behind())));
            }
        }, cleared);
        events.add(changed);
        return events;
    }

    /**
     * GM only: moves PCs to another party of the players', and NPCs kept in the parties to any other, where the players
     * do not see them until the GM shows them again.
     */
    public @NonNull List<BoardEvent> join(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                          PartyMemberCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelParty party = require(land, cmd.partyId());
        List<UUID> wanted = cmd.characterIds() == null ? List.of() : cmd.characterIds();
        if (wanted.isEmpty() || wanted.size() > BoardValidation.MAX_TOKENS_PER_MAP) {
            throw Errors.badRequest("Choose who is to be in the party");
        }
        Map<UUID, Token> here = here(mapId);
        Set<UUID> pcs = pcs(map);
        for (UUID character : wanted) {
            if (character == null || !pcs.contains(character) && !here.containsKey(character)) {
                throw Errors.notFound("That PC or NPC is in no party");
            }
            if (pcs.contains(character)) {
                requireTakes(party, TokenType.PC);
            }
        }
        List<UUID> moving = wanted.stream().distinct()
                .filter(character -> !land.partyOf(character).id().equals(party.id())).toList();
        List<Token> moved = moving.stream().map(here::get).filter(Objects::nonNull).toList();
        requireRoomInParty(keptIn(land, party, here),
                moved.stream().filter(token -> token.getOwnerParticipantId() == null).count());
        List<BoardEvent> events = new ArrayList<>();
        BoardEvent changed = change(land, () -> {
            moved.stream().filter(token -> token.getType() == TokenType.NPC && token.isRevealed()).forEach(token -> {
                token.setRevealed(false);
                events.add(BoardEvent.tokenUpdated(mapId, tokens.dto(tokenRows.save(token)), map.isRevealed()));
            });
            putIn(land, party.id(), moving);
        });
        events.add(changed);
        return events;
    }

    /**
     * New tokens of the map are in the party (null: the first): what the boards are told, of them first. The caller has
     * asked whether they fit ({@link #requireFits}).
     */
    @NonNull List<BoardEvent> arrive(GameMap map, @Nullable UUID partyId, Supplier<List<Token>> arriving) {
        TravelMap land = require(map.getId());
        UUID party = require(land, partyId).id();
        List<BoardEvent> events = new ArrayList<>();
        BoardEvent changed = change(land, () -> {
            List<Token> arrived = arriving.get();
            arrived.forEach(token -> events.add(BoardEvent.tokenAdded(map.getId(), tokens.dto(token))));
            putIn(land, party, arrived.stream().map(Token::getCharacterId).toList());
        });
        events.add(changed);
        return events;
    }

    /**
     * Refuses those of these types when the party (null: the first) takes none such, or when it would have too many:
     * {@code more} of them are not controlled by a player.
     */
    void requireFits(GameMap map, @Nullable UUID partyId, List<TokenType> types, long more) {
        TravelMap land = require(map.getId());
        TravelParty party = require(land, partyId);
        types.forEach(type -> requireTakes(party, type));
        requireRoomInParty(keptIn(land, party, here(map.getId())), more);
    }

    private static void requireTakes(TravelParty party, TokenType type) {
        if (type == TokenType.PC && !party.ofPlayers()) {
            throw Errors.badRequest("PCs are in no party of NPCs");
        }
    }

    /** How many the GM keeps in the party that no player controls. */
    private static long keptIn(TravelMap land, TravelParty party, Map<UUID, Token> here) {
        return here.values().stream().filter(token -> token.getOwnerParticipantId() == null
                && land.partyOf(token.getCharacterId()).id().equals(party.id())).count();
    }

    /**
     * Refuses tokens of the map that an undo puts back when a party of NPCs they come back to has too many by now. One of
     * the players' may hold more: it takes in those of a party taken off the map.
     */
    void requireRoomAgain(GameMap map, List<Token> back) {
        TravelMap land = require(map.getId());
        Map<UUID, Token> here = here(map.getId());
        land.getParties().stream().filter(party -> !party.ofPlayers()).forEach(party ->
                requireRoomInParty(keptIn(land, party, here), back.stream()
                        .filter(token -> land.partyOf(token.getCharacterId()).id().equals(party.id())).count()));
    }

    private static void requireRoomInParty(long now, long more) {
        if (more > 0 && now + more > MAX_IN_PARTY) {
            throw Errors.badRequest("A party has at most " + MAX_IN_PARTY + " PCs and NPCs besides the players' PCs");
        }
    }

    /** The characters are in the party, and in no other: the first one lists nobody, as it has those in no other. */
    private static void putIn(TravelMap land, UUID partyId, List<UUID> characters) {
        characters.forEach(character -> leave(land, character));
        if (!partyId.equals(land.getMapId())) {
            TravelParty now = require(land, partyId);
            List<UUID> members = new ArrayList<>(now.members());
            members.addAll(characters);
            land.put(now.withMembers(members));
        }
    }

    /** The map's own tokens by character, in the order they were made: each character has one at most. */
    private @NonNull Map<UUID, Token> here(UUID mapId) {
        Map<UUID, Token> here = new LinkedHashMap<>();
        tokenRows.findByMapIdOrderByCreatedAt(mapId).forEach(token -> here.putIfAbsent(token.getCharacterId(), token));
        return here;
    }

    /** GM only: whether the players know of a party of NPCs, where they have explored. */
    public @NonNull BoardEvent hide(ParticipantPrincipal actor, UUID sessionId, UUID mapId, HidePartyCommand cmd) {
        access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelParty party = require(land, cmd.partyId());
        if (party.ofPlayers()) {
            throw Errors.badRequest("The players always know of their own parties");
        }
        return change(land, () -> land.put(party.withHidden(cmd.hidden())));
    }

    /** GM only: how far a party is behind the in-game time: not at all once it has waited for it. */
    public @NonNull BoardEvent setBehind(ParticipantPrincipal actor, UUID sessionId, UUID mapId, PartyTimeCommand cmd) {
        access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelParty party = require(land, cmd.partyId());
        requireBehind(cmd.behind());
        if (!party.ofPlayers()) {
            throw Errors.badRequest("A party of NPCs keeps no time");
        }
        return change(land, () -> land.put(party.withBehind(cmd.behind())));
    }

    /** GM only: what a party is called on the map, and its picture there. */
    public @NonNull BoardEvent setLook(ParticipantPrincipal actor, UUID sessionId, UUID mapId, PartyLookCommand cmd) {
        access.gmTravelMap(actor, sessionId, mapId);
        access.requireImageOrNone(sessionId, cmd.imageId());
        TravelMap land = require(mapId);
        TravelParty party = require(land, cmd.partyId());
        String name = name(cmd.name(), party.kind());
        limits.requireLength(Limit.PARTY_NAME_LENGTH, "The party's name", name, party.name());
        return change(land, () -> land.put(party.withName(name).withImageId(cmd.imageId())));
    }

    /**
     * Who rests with a party (null: the first) of a travel map: its PCs by name, and with one of the players' the NPCs in
     * it after them; on another map the PCs there.
     *
     * @throws org.springframework.web.server.ResponseStatusException 404 when the map has no such party
     */
    @NonNull List<TokenDto> restingWith(GameMap map, @Nullable UUID partyId) {
        List<TokenDto> all = tokens.pcsOn(map);
        if (!map.isTravel()) {
            return all;
        }
        TravelMap land = require(map.getId());
        TravelParty party = require(land, partyId);
        Stream<TokenDto> npcs = !party.ofPlayers() ? Stream.empty()
                : tokens.onMap(map.getSessionId(), map.getId()).stream()
                .filter(token -> token.type() == TokenType.NPC)
                .sorted(Comparator.comparing(TokenDto::label, String.CASE_INSENSITIVE_ORDER));
        return Stream.concat(all.stream(), npcs)
                .filter(token -> land.partyOf(token.characterId()).id().equals(party.id())).toList();
    }

    /**
     * How a while passed for a party.
     *
     * @param used   how many seconds of it the party was behind the in-game time, which does not move for them
     * @param passed how many are left, by which the in-game time moves
     * @param others the parties that are behind by those now
     * @param events what the boards are told of the parties; none when none is behind by more or less
     */
    record Spent(UUID mapId, UUID partyId, long used, long passed, List<UUID> others, List<BoardEvent> events) {
    }

    /** A while passes for a party (null: the first) while the campaign keeps its time: how much of it the time moves. */
    @NonNull Spent spend(GameMap map, @Nullable UUID partyId, long seconds) {
        TravelMap land = require(map.getId());
        TravelParty party = land.party(partyId);
        if (party == null) { // taken off the map on its way
            return new Spent(map.getId(), partyId, 0, seconds, List.of(), List.of());
        }
        long used = Math.min(party.behind(), seconds);
        long passed = seconds - used;
        List<TravelParty> others = passed == 0 ? List.of() : land.getParties().stream()
                .filter(other -> other.ofPlayers() && !other.id().equals(party.id())).toList();
        if (used == 0 && others.isEmpty()) {
            return new Spent(map.getId(), party.id(), used, passed, List.of(), List.of());
        }
        BoardEvent event = change(land, () -> {
            land.put(party.withBehind(party.behind() - used));
            others.forEach(other -> land.put(later(other, passed)));
        });
        return new Spent(map.getId(), party.id(), used, passed, others.stream().map(TravelParty::id).toList(),
                List.of(event));
    }

    /** Takes back how a while passed for a party: the events. */
    @NonNull List<BoardEvent> takeBack(Spent spent) {
        TravelMap land = lands.findById(spent.mapId()).orElse(null);
        if (land == null || spent.used() == 0 && spent.others().isEmpty()) {
            return List.of();
        }
        return List.of(change(land, () -> {
            TravelParty party = land.party(spent.partyId());
            if (party != null) {
                land.put(later(party, spent.used()));
            }
            for (UUID id : spent.others()) {
                TravelParty other = land.party(id);
                if (other != null) {
                    land.put(other.withBehind(Math.max(0, other.behind() - spent.passed())));
                }
            }
        }));
    }

    /**
     * The parties of an archive's travel map, the first one first, checked, with ids of their own and without their
     * members: {@link #linkMembers} adds those once the PCs are there.
     */
    static @NonNull List<TravelParty> imported(UUID mapId, List<TravelPartyDto> from, int hexes, Pictures pictures) {
        requireRoom(from.size());
        List<TravelParty> parties = new ArrayList<>();
        for (TravelPartyDto wanted : from) {
            if (wanted == null) {
                throw Errors.badRequest("A party is missing");
            }
            TravelParty party = checked(wanted, parties.isEmpty() ? mapId : UUID.randomUUID(),
                    pictures.of(wanted.imageId()), hexes);
            if (parties.isEmpty() && !party.ofPlayers()) {
                throw Errors.badRequest("The first party is of the players' PCs");
            }
            parties.add(party);
        }
        return caughtUp(parties);
    }

    /** The picture that one of an archive is here; null for none. */
    interface Pictures {
        @Nullable UUID of(@Nullable UUID archived);
    }

    /**
     * Has the PCs and NPCs of an archive be in the parties they were: {@code characterIds} are their new ids by the old.
     * In a party of NPCs are only NPCs of the map's own, which the players do not see, as many as it may have: others are
     * in the first.
     */
    void linkMembers(UUID mapId, List<TravelPartyDto> from, Map<UUID, UUID> characterIds) {
        TravelMap land = require(mapId);
        List<TravelParty> parties = land.getParties();
        Set<UUID> taken = new HashSet<>();
        Map<UUID, Token> here = here(mapId);
        // A file whose maps share an id links them all to one, each in place of what the one before it did
        for (int i = 1; i < Math.min(from.size(), parties.size()); i++) {
            List<UUID> members = from.get(i).members();
            boolean ofPlayers = parties.get(i).ofPlayers();
            land.put(parties.get(i).withMembers(members == null ? List.of() : members.stream()
                    .filter(Objects::nonNull).map(characterIds::get)
                    .filter(id -> id != null && (ofPlayers || isNpc(here.get(id))) && taken.add(id))
                    .limit(ofPlayers ? Long.MAX_VALUE : MAX_IN_PARTY).toList()));
        }
        players.letGo(land, 0);
        lands.save(land);
        here.values().stream().filter(token -> token.getType() == TokenType.NPC && token.isRevealed()
                && !land.partyOf(token.getCharacterId()).ofPlayers()).forEach(token -> {
            token.setRevealed(false);
            tokenRows.save(token);
        });
    }

    private static boolean isNpc(@Nullable Token token) {
        return token != null && token.getType() == TokenType.NPC;
    }

    private static @NonNull TravelParty checked(TravelPartyDto wanted, UUID id, @Nullable UUID imageId, int hexes) {
        TravelPartyKind kind = wanted.kind() == null ? TravelPartyKind.PLAYERS : wanted.kind();
        boolean players = kind == TravelPartyKind.PLAYERS;
        if (wanted.hex() != null && (wanted.hex() < 0 || wanted.hex() >= hexes)) {
            throw Errors.badRequest("That hex is not on the map");
        }
        long behind = wanted.behind() == null || !players ? 0 : wanted.behind();
        requireBehind(behind);
        return new TravelParty(id, kind, wanted.hex(), name(wanted.name(), kind), imageId, !players && !Boolean.FALSE.equals(wanted.hidden()),
                behind, List.of());
    }

    private static String name(@Nullable String name, TravelPartyKind kind) {
        return TravelMaps.named(name, kind == TravelPartyKind.PLAYERS ? TravelMap.THE_PARTY : "NPCs",
                TravelMaps.MAX_PARTY_NAME, "The party's name");
    }

    /** The party behind by so many seconds more, at most as many as it may be. */
    private static @NonNull TravelParty later(TravelParty party, long seconds) {
        return party.withBehind(Math.min(TimeKeeper.MAX_NOW, party.behind() + seconds));
    }

    private static void requireBehind(long behind) {
        if (behind < 0 || behind > TimeKeeper.MAX_NOW) {
            throw Errors.badRequest("A party cannot be that far behind");
        }
    }

    private static void requireRoom(int parties) {
        if (parties > MAX_PARTIES) {
            throw Errors.badRequest("A travel map has at most " + MAX_PARTIES + " parties");
        }
    }

    /** The character is in no party but the first. */
    private static void leave(TravelMap land, UUID characterId) {
        TravelParty party = land.partyOf(characterId);
        land.put(party.withMembers(party.members().stream().filter(id -> !id.equals(characterId)).toList()));
    }

    /** The characters of the PCs in the parties. */
    private Set<UUID> pcs(GameMap map) {
        return tokens.pcsOn(map).stream().map(TokenDto::characterId).collect(Collectors.toSet());
    }

    private @NonNull BoardEvent change(TravelMap land, Runnable change) {
        return change(land, change, List.of());
    }

    /**
     * Changes the parties and keeps the land; {@code cleared} are the players whose suggestions went with it. The GMs are
     * told of what is other than it was, and the players of what they see of that.
     */
    private @NonNull BoardEvent change(TravelMap land, Runnable change, List<UUID> cleared) {
        List<TravelParty> before = land.getParties();
        TravelKnowledge known = TravelKnowledge.ofParties(land, players.of(land));
        change.run();
        players.letGo(land, PartyPlayers.KEPT);
        caughtUp(land.getParties()).forEach(land::put);
        lands.save(land);
        List<UUID> left = cleared.isEmpty() ? null : cleared;
        List<TravelPartyDto> changed = land.getParties().stream().filter(party -> !before.contains(party))
                .map(TravelPartyDto::from).toList();
        List<UUID> gone = before.stream().map(TravelParty::id).filter(id -> land.party(id) == null).toList();
        return TravelMaps.changed(land.getMapId(), TravelChange.builder().parties(changed.isEmpty() ? null : changed)
                        .partiesGone(gone.isEmpty() ? null : gone).suggestionsGone(left).build(),
                TravelKnowledge.ofParties(land, players.of(land)).since(known).suggestionsGone(left).build());
    }

    /** The parties with the one of the players' that has come furthest up with the in-game time. */
    private static @NonNull List<TravelParty> caughtUp(List<TravelParty> parties) {
        long least = parties.stream().filter(TravelParty::ofPlayers).mapToLong(TravelParty::behind).min().orElse(0);
        return parties.stream().map(party -> party.ofPlayers() ? party.withBehind(party.behind() - least) : party)
                .toList();
    }

    /** The party with the id (null: the first); refused when the map has none. */
    static @NonNull TravelParty require(TravelMap land, @Nullable UUID partyId) {
        TravelParty party = land.party(partyId);
        if (party == null) {
            throw gone();
        }
        return party;
    }

    static @NonNull RuntimeException gone() {
        return Errors.notFound("The party is no longer on the map");
    }

    private TravelMap require(UUID mapId) {
        return lands.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
    }
}
