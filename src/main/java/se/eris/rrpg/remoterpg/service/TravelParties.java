package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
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
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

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

    private final TravelMapRepository lands;
    private final BoardAccess access;
    private final TravelSuggestions suggestions;
    private final TokenCache tokens;
    private final PartyPlayers players;
    private final Limits limits;
    /** What was deleted lately: a PC among it may come back to its party. */
    private final UndoStash undo;

    public TravelParties(TravelMapRepository lands, BoardAccess access, TravelSuggestions suggestions, TokenCache tokens,
                         PartyPlayers players, Limits limits, UndoStash undo) {
        this.undo = undo;
        this.lands = lands;
        this.access = access;
        this.suggestions = suggestions;
        this.tokens = tokens;
        this.players = players;
        this.limits = limits;
    }

    /**
     * GM only: adds a party, or puts one back as it was. The client gives the id, so it can select it at once. The PCs in
     * it leave the parties they were in. One that was deleted, and may be put back still, is in it once it is.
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
        Set<UUID> pcs = new HashSet<>(pcs(map));
        pcs.addAll(undo.pcs(sessionId));
        List<UUID> members = wanted.members() == null || !party.ofPlayers() ? List.of()
                : wanted.members().stream().filter(pcs::contains).distinct().toList();
        return change(land, () -> {
            members.forEach(character -> leave(land, character));
            land.put(party.withMembers(members));
        });
    }

    /** GM only: takes a party off the map. Its PCs join the first one, which is then as far on as the two were. */
    public @NonNull BoardEvent remove(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemovePartyCommand cmd) {
        access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelParty party = require(land, cmd.partyId());
        TravelParty first = land.party(null);
        if (party.equals(first)) {
            throw Errors.badRequest("The first party stays");
        }
        List<UUID> cleared = suggestions.clear(mapId, party.id());
        return change(land, () -> {
            land.removeParty(party.id());
            if (party.ofPlayers()) {
                land.put(first.withBehind(Math.min(first.behind(), party.behind())));
            }
        }, cleared);
    }

    /** GM only: moves a PC to another party of the players'. */
    public @NonNull BoardEvent join(ParticipantPrincipal actor, UUID sessionId, UUID mapId, PartyMemberCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelParty party = require(land, cmd.partyId());
        if (!party.ofPlayers()) {
            throw Errors.badRequest("The players' PCs are in no party of NPCs");
        }
        if (cmd.characterId() == null || !pcs(map).contains(cmd.characterId())) {
            throw Errors.notFound("No player has that PC");
        }
        return change(land, () -> {
            leave(land, cmd.characterId());
            if (!party.id().equals(mapId)) { // the first has those in no other
                TravelParty now = require(land, party.id());
                List<UUID> members = new ArrayList<>(now.members());
                members.add(cmd.characterId());
                land.put(now.withMembers(members));
            }
        });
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
     * The PCs that rest or are taken along with a party (null: the first) of a travel map, by name; on another map all
     * there.
     *
     * @throws org.springframework.web.server.ResponseStatusException 404 when the map has no such party
     */
    @NonNull List<TokenDto> pcsOf(GameMap map, @Nullable UUID partyId) {
        List<TokenDto> all = tokens.pcsOn(map);
        if (!map.isTravel()) {
            return all;
        }
        TravelMap land = require(map.getId());
        UUID party = require(land, partyId).id();
        return all.stream().filter(pc -> land.partyOf(pc.characterId()).id().equals(party)).toList();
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

    /** Has the PCs of an archive be in the parties they were: {@code characterIds} are their new ids by the old. */
    void linkMembers(UUID mapId, List<TravelPartyDto> from, Map<UUID, UUID> characterIds) {
        TravelMap land = require(mapId);
        List<TravelParty> parties = land.getParties();
        Set<UUID> taken = new HashSet<>();
        // A file whose maps share an id links them all to one, each in place of what the one before it did
        for (int i = 1; i < Math.min(from.size(), parties.size()); i++) {
            List<UUID> members = from.get(i).members();
            if (parties.get(i).ofPlayers()) {
                land.put(parties.get(i).withMembers(members == null ? List.of() : members.stream()
                        .filter(Objects::nonNull).map(characterIds::get).filter(id -> id != null && taken.add(id))
                        .toList()));
            }
        }
        players.letGo(land, 0);
        lands.save(land);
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

    /** The PC is in no party but the first. */
    private static void leave(TravelMap land, UUID characterId) {
        TravelParty party = land.partyOf(characterId);
        land.put(party.withMembers(party.members().stream().filter(id -> !id.equals(characterId)).toList()));
    }

    /** The characters of the players' PCs. */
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
