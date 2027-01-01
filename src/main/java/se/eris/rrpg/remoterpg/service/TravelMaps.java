package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.TravelEncounter;
import se.eris.rrpg.remoterpg.domain.TravelGrid;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelPicture;
import se.eris.rrpg.remoterpg.domain.TravelRules;
import se.eris.rrpg.remoterpg.domain.TravelSite;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelTimes;
import se.eris.rrpg.remoterpg.domain.TravelVegetation;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.DismissSuggestionCommand;
import se.eris.rrpg.remoterpg.dto.ExploreHexesCommand;
import se.eris.rrpg.remoterpg.dto.HideSiteCommand;
import se.eris.rrpg.remoterpg.dto.MoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.PlacePartyCommand;
import se.eris.rrpg.remoterpg.dto.RemoveSiteCommand;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.dto.TravelSiteDto;
import se.eris.rrpg.remoterpg.dto.TravelSuggestionDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.repository.TravelSiteRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

/**
 * What is on the campaigns' travel maps: the land and its sites, made by the GM, and the parties that travel over it (see
 * {@link TravelParties} for which there are). The
 * players know it hex by hex as they explore it (see {@link TravelKnowledge}).
 */
@Service
@Transactional
public class TravelMaps {

    /** How many sites a map may have. */
    static final int MAX_SITES = 200;
    static final int MAX_PARTY_NAME = 60;
    /** How many hexes a route may have: what a player suggests is sent to everybody, and kept. */
    public static final int MAX_ROUTE = 500;
    private static final int MAX_TABLE_NAME = 100;
    /** What the players are told of a change that is none of theirs. */
    private static final TravelChange NOTHING = TravelChange.builder().build();

    private final TravelMapRepository lands;
    private final TravelSiteRepository sites;
    private final GameMapRepository maps;
    private final BoardAccess access;
    private final TravelSuggestions suggestions;
    private final RemovedSites removed;
    private final SitesHiddenByMoves hiddenByMoves;
    private final ParticipantRepository participants;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;
    private final PartyPlayers players;

    public TravelMaps(TravelMapRepository lands, TravelSiteRepository sites, GameMapRepository maps,
                      BoardAccess access, TravelSuggestions suggestions, RemovedSites removed,
                      SitesHiddenByMoves hiddenByMoves, ParticipantRepository participants,
                      PartyPlayers players, Limits limits) {
        this.limits = limits;
        this.players = players;
        this.lands = lands;
        this.sites = sites;
        this.maps = maps;
        this.access = access;
        this.suggestions = suggestions;
        this.removed = removed;
        this.hiddenByMoves = hiddenByMoves;
        this.participants = participants;
    }

    /** Makes the new map {@code map} a travel map; it is still to be saved, and its land after it. */
    @NonNull TravelMap blank(GameMap map, NewTravelMap wanted) {
        if (wanted.shape() == null || wanted.terrain() == null) {
            throw Errors.badRequest("A travel map needs its hexes' shape and a terrain to begin with");
        }
        TravelGrid grid = requireGrid(new TravelGrid(wanted.shape(), wanted.columns(), wanted.rows()));
        long most = limits.of(Limit.TRAVEL_MAP_HEXES);
        if (Math.max(grid.columns(), grid.rows()) > most) {
            throw Errors.overLimit("A travel map can be at most " + most + " hexes across and down");
        }
        TravelPicture picture = picture(map.getSessionId(), wanted.picture());
        map.becomeTravelMap(grid);
        map.setTravelRules(map.getTravelRules().withBase(wanted.terrain()));
        TravelMap land = TravelMap.blank(map.getId(), wanted.columns(), wanted.rows(), wanted.terrain());
        land.setPicture(picture);
        return land;
    }

    /** The picture wanted, checked; null for none. */
    private @Nullable TravelPicture picture(UUID sessionId, @Nullable TravelPicture wanted) {
        if (wanted == null || wanted.imageId() == null) {
            return null;
        }
        access.requireImage(sessionId, wanted.imageId());
        return placed(wanted);
    }

    /** The picture, once it is not too large or small, or too far off. */
    private static @NonNull TravelPicture placed(TravelPicture picture) {
        if (!(picture.scale() >= TravelPicture.MIN_SCALE && picture.scale() <= TravelPicture.MAX_SCALE)) {
            throw Errors.badRequest("The picture cannot be drawn that large or small");
        }
        if (!BoardValidation.within(picture.x(), TravelPicture.MAX_OFFSET)
                || !BoardValidation.within(picture.y(), TravelPicture.MAX_OFFSET)) {
            throw Errors.badRequest("The picture can be moved at most " + TravelPicture.MAX_OFFSET + " pixels");
        }
        return picture;
    }

    private static @NonNull TravelGrid requireGrid(TravelGrid grid) {
        if (!grid.shape().hexes()) {
            throw Errors.badRequest("A travel map is made of hexes");
        }
        if (Math.min(grid.columns(), grid.rows()) < TravelGrid.MIN_SIDE
                || Math.max(grid.columns(), grid.rows()) > TravelGrid.MAX_SIDE) {
            throw Errors.badRequest("A travel map is " + TravelGrid.MIN_SIDE + " to " + TravelGrid.MAX_SIDE
                    + " hexes across and down");
        }
        return grid;
    }

    /** Keeps the land of a map that has been saved. */
    void add(TravelMap land) {
        lands.save(land);
    }

    /** GM only: gives hexes new values, as the brush painted them or as they were before it. */
    public @NonNull BoardEvent paint(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelHexes painted) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelGrid grid = land.grid(map.getGridShape());
        requireHexes(grid, painted);
        List<Integer> hexes = painted.hexes();
        PartyPlayers.InParties people = players.of(land);
        TravelKnowledge before = TravelKnowledge.of(land, grid, hexes, List.of(), people);
        for (int i = 0; i < hexes.size(); i++) {
            int hex = hexes.get(i);
            if (painted.terrain() != null) {
                land.getTerrain()[hex] = painted.terrain()[i];
            }
            if (painted.vegetation() != null) {
                land.getVegetation()[hex] = painted.vegetation()[i];
            }
            if (painted.altitude() != null) {
                TravelMap.putAltitude(land.getAltitude(), hex, TravelMap.altitudeAt(painted.altitude(), i));
            }
            if (painted.lines() != null) {
                land.getLines()[hex] = onTheMap(grid, hex, painted.lines()[i]);
            }
            if (painted.sideRoads() != null) {
                TravelMap.putSideRoads(land.getSideRoads(), hex,
                        sidesOnTheMap(grid, hex, TravelMap.sideRoadsAt(painted.sideRoads(), i)));
            }
            if (painted.painted() != null) {
                land.setPainted(hex, painted.painted()[i] != 0);
            }
        }
        lands.save(land);
        return changed(mapId, TravelChange.builder().hexes(stored(land, hexes, painted)).build(),
                TravelKnowledge.of(land, grid, hexes, List.of(), people).since(before).build());
    }

    /** GM only: what the land is painted over; without an image, nothing. The players hear nothing of it. */
    public @NonNull BoardEvent setPicture(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                          TravelPicture wanted) {
        access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelPicture picture = picture(sessionId, wanted);
        land.setPicture(picture);
        lands.save(land);
        return changed(mapId, TravelChange.builder().picture(picture == null ? TravelPicture.NONE : picture).build(),
                NOTHING);
    }

    /** GM only: marks hexes as explored by the players, or as not. */
    public @NonNull BoardEvent explore(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                       ExploreHexesCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelGrid grid = land.grid(map.getGridShape());
        requireOnMap(grid, cmd.hexes());
        return explored(land, grid, cmd.hexes(), cmd.explored(), null);
    }

    /** GM only: puts a party in a hex, which explores what is around it, or takes that back; no time passes. */
    public @NonNull BoardEvent placeParty(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                          PlacePartyCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelGrid grid = require(mapId).grid(map.getGridShape());
        boolean takenBack = cmd.unexplore() != null;
        if (cmd.hex() != null) {
            requireHex(grid, cmd.hex());
        } else if (!takenBack) {
            throw Errors.badRequest("Which hex is missing");
        }
        if (takenBack && !cmd.unexplore().isEmpty()) {
            requireOnMap(grid, cmd.unexplore());
        }
        return takenBack ? goBack(map, cmd.partyId(), cmd.hex(), cmd.unexplore()) : goTo(map, cmd.partyId(), cmd.hex());
    }

    /** A party (null: the first) comes to a hex, which explores what is around it, unless it is one of NPCs. */
    @NonNull BoardEvent goTo(GameMap map, @Nullable UUID partyId, int hex) {
        TravelMap land = require(map.getId());
        TravelGrid grid = land.grid(map.getGridShape());
        TravelParty party = TravelParties.require(land, partyId);
        return explored(land, grid, party.ofPlayers() ? grid.around(hex, map.getTravelRules().exploredAround())
                : List.of(), true, party.withHex(hex));
    }

    /**
     * The party is back in a hex (null: nowhere yet), and those it explored since are hidden again, but for those around
     * another of the players' parties.
     */
    @NonNull BoardEvent goBack(GameMap map, @Nullable UUID partyId, @Nullable Integer hex, List<Integer> unexplore) {
        TravelMap land = require(map.getId());
        TravelGrid grid = land.grid(map.getGridShape());
        TravelParty party = TravelParties.require(land, partyId);
        Set<Integer> seen = new HashSet<>();
        land.getParties().stream().filter(other -> other.ofPlayers() && other.hex() != null
                        && !other.id().equals(party.id()))
                .forEach(other -> seen.addAll(grid.around(other.hex(), map.getTravelRules().exploredAround())));
        return explored(land, grid, unexplore.stream().filter(there -> !seen.contains(there)).toList(), false,
                party.withHex(hex));
    }

    /** The party with the id as it is now; null when the map has it no more. */
    @Nullable TravelParty party(GameMap map, UUID partyId) {
        return require(map.getId()).party(partyId);
    }

    /** A route the party can go: from where, the hexes after that one, and how many minutes each of them takes. */
    record Route(int from, List<Integer> hexes, List<Integer> minutes) {
    }

    /** The route as the party can go it; refused when it cannot. */
    @NonNull Route route(GameMap map, TravelCommand wanted) {
        TravelMap land = require(map.getId());
        TravelGrid grid = land.grid(map.getGridShape());
        int from = requireRoute(land, grid, wanted);
        List<Integer> minutes = new ArrayList<>();
        int at = from;
        for (int next : wanted.hexes()) {
            int takes = map.getTravelRules().times().minutes(land, grid, wanted.way(), at, next);
            // A boat lands where it comes ashore: it does not go on over land, or from there to other water.
            boolean ashore = wanted.way() == TravelWay.BOAT && at != from && !land.isWater(at);
            if (takes < 0 || ashore) {
                throw Errors.badRequest("The party cannot go that way "
                        + (wanted.way() == TravelWay.BOAT ? "by boat" : "on foot"));
            }
            minutes.add(takes);
            at = next;
        }
        return new Route(from, List.copyOf(wanted.hexes()), minutes);
    }

    /**
     * What the party may meet in each hex of the route, in its order; null for a hex with nothing to meet (GM).
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 for a route that cannot be gone; 409 on a map
     *                                                                hidden from the players, where nobody travels
     */
    @Transactional(readOnly = true)
    public @NonNull List<@Nullable TravelEncounter> encountersOn(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                                                 TravelCommand wanted) {
        GameMap map = travelable(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelRules rules = map.getTravelRules();
        List<TravelEncounter> encounters = new ArrayList<>();
        for (int hex : route(map, wanted).hexes()) {
            encounters.add(rules.encounterIn(TravelTerrain.of(land.getTerrain()[hex]),
                    TravelVegetation.values()[land.getVegetation()[hex]]));
        }
        return encounters;
    }

    /** The travel map, for the GM to have the party travel on it; refused while it is hidden from the players. */
    @NonNull GameMap travelable(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        if (!map.isRevealed()) {
            throw Errors.conflict("Show the map to the players before the party travels on it");
        }
        return map;
    }

    /**
     * A player suggests a route from where the party is, in place of the one they suggested before; everybody who sees
     * the map sees it. Whether the party can go that way is for the GM to find out: refusing it would tell the player
     * what lies in the hexes they have not explored.
     */
    public @NonNull BoardEvent suggest(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelCommand wanted) {
        GameMap map = access.travelMapFor(actor, sessionId, mapId);
        if (actor.isGm()) {
            throw Errors.badRequest("Only players suggest where to go");
        }
        // Removed, or the campaign put in the trash, while this waited for the campaign's turn, they would leave a route
        // nobody takes away.
        if (participants.findById(actor.participantId()).filter(one -> one.getSessionId().equals(sessionId)).isEmpty()) {
            throw Errors.forbidden("You are no longer in this campaign");
        }
        TravelMap land = require(mapId);
        TravelParty party = land.party(wanted.partyId());
        if (party != null && !party.ofPlayers()) { // answered as one that is gone: it may be hidden from the player
            throw TravelParties.gone();
        }
        requireRoute(land, land.grid(map.getGridShape()), wanted);
        TravelSuggestionDto route = new TravelSuggestionDto(actor.participantId(), List.copyOf(wanted.hexes()),
                wanted.way(), wanted.partyId() == null ? mapId : wanted.partyId());
        suggestions.put(sessionId, mapId, route);
        TravelChange change = TravelChange.builder().suggestions(List.of(route)).build();
        return changed(mapId, change, change);
    }

    /** Takes a suggested route away: a player their own, the GM anybody's. Null when there was none: nothing changed. */
    public @Nullable BoardEvent dismiss(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                        DismissSuggestionCommand cmd) {
        access.travelMapFor(actor, sessionId, mapId);
        UUID whose = cmd.participantId() == null ? actor.participantId() : cmd.participantId();
        if (!actor.isGm() && !whose.equals(actor.participantId())) {
            throw Errors.forbidden("You can only remove your own suggestion");
        }
        if (!suggestions.remove(mapId, whose)) {
            return null;
        }
        TravelChange change = TravelChange.builder().suggestionsGone(List.of(whose)).build();
        return changed(mapId, change, change);
    }

    /** Refuses a route that is empty, is not from hex to hex next to it or begins elsewhere than the party is: where. */
    private static int requireRoute(TravelMap land, TravelGrid grid, TravelCommand wanted) {
        TravelParty party = TravelParties.require(land, wanted.partyId());
        if (!party.ofPlayers()) {
            throw Errors.badRequest("Only the players' parties travel");
        }
        Integer from = party.hex();
        if (from == null) {
            throw Errors.badRequest("The party is not on the map yet");
        }
        if (wanted.way() == null || wanted.hexes() == null) {
            throw Errors.badRequest("Where to and how is missing");
        }
        if (wanted.hexes().size() > MAX_ROUTE) {
            throw Errors.badRequest("That is too far at once: at most " + MAX_ROUTE + " hexes");
        }
        requireOnMap(grid, wanted.hexes());
        int at = from;
        for (int next : wanted.hexes()) {
            if (next == from || !grid.around(at, 1).contains(next)) {
                throw Errors.badRequest("The route does not go from the party from hex to hex");
            }
            at = next;
        }
        return from;
    }

    /**
     * Explores the hexes, or hides them again, and keeps the land; {@code moved} is a party as it is once it
     * moved with that, and then the routes suggested from where it was are gone.
     */
    private @NonNull BoardEvent explored(TravelMap land, TravelGrid grid, List<Integer> hexes, boolean explored,
                                         @Nullable TravelParty moved) {
        // A river or road belongs to one of the two hexes it lies between: those around may show more, or less.
        Set<Integer> touched = new LinkedHashSet<>();
        hexes.stream().filter(hex -> land.isExplored(hex) != explored)
                .forEach(hex -> touched.addAll(grid.around(hex, 1)));
        List<TravelSite> onMap = touched.isEmpty() ? List.of() : sites.findByMapIdOrderByCreatedAt(land.getMapId());
        PartyPlayers.InParties people = players.of(land);
        TravelKnowledge before = TravelKnowledge.of(land, grid, touched, onMap, people);
        List<Integer> changed = hexes.stream().filter(hex -> land.setExplored(hex, explored)).toList();
        if (moved != null) {
            land.put(moved);
        }
        lands.save(land);
        List<Integer> told = changed.isEmpty() ? null : changed;
        List<UUID> cleared = moved == null ? List.of() : suggestions.clear(land.getMapId(), moved.id());
        List<UUID> left = cleared.isEmpty() ? null : cleared;
        TravelChange change = TravelChange.builder().explored(explored ? told : null)
                .unexplored(explored ? null : told)
                .parties(moved == null ? null : List.of(TravelPartyDto.from(moved))).suggestionsGone(left).build();
        return changed(land.getMapId(), change, TravelKnowledge.of(land, grid, touched, onMap, people).since(before)
                .explored(change.explored()).unexplored(change.unexplored())
                .suggestionsGone(left).build());
    }

    /** GM only: what is chosen for the map, of which the players are told how long the hexes take. */
    public @NonNull BoardEvent setRules(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelRules rules) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelTimes before = map.getTravelRules().times();
        map.setTravelRules(checked(rules).withBase(map.getTravelRules().base()));
        maps.save(map);
        TravelTimes times = map.getTravelRules().times();
        return changed(mapId, TravelChange.builder().rules(map.getTravelRules()).build(),
                times.equals(before) ? NOTHING : TravelChange.builder().times(times).build());
    }

    /**
     * GM only: adds a site that was never there before. The client gives the id, so it can open it at once. In a hex the
     * players have explored it is hidden until the GM shows it.
     */
    public @NonNull BoardEvent addSite(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelSiteDto wanted) {
        return saveSite(actor, sessionId, mapId, wanted, true);
    }

    /**
     * GM only: changes what a site is, says and leads to, or puts one back that was taken off the map. It never moves a
     * site on the map nor shows a hidden one, as whoever types in it may not have heard of the latest: {@link #moveSite}
     * and {@link #hideSite} do. One put back so late that nobody knows any more whether it was hidden is hidden.
     */
    public @NonNull BoardEvent saveSite(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelSiteDto wanted) {
        return saveSite(actor, sessionId, mapId, wanted, false);
    }

    private @NonNull BoardEvent saveSite(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelSiteDto wanted,
                                         boolean isNew) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelGrid grid = land.grid(map.getGridShape());
        if (wanted.id() == null) {
            throw Errors.badRequest("Site id is required");
        }
        List<TravelSite> onMap = sites.findByMapIdOrderByCreatedAt(mapId);
        TravelSite site = onMap.stream().filter(s -> s.getId().equals(wanted.id())).findFirst().orElse(null);
        PartyPlayers.InParties people = players.of(land);
        TravelKnowledge before = TravelKnowledge.of(land, grid, List.of(),
                site == null ? List.of() : List.of(site), people);
        requireLengths(wanted, site == null ? removed.lengthsOf(mapId, wanted.id()) : SiteLengths.of(site));
        if (site == null || isNew) {
            site = added(sessionId, land, grid, onMap, wanted, isNew);
        } else if (wanted.hidden()) { // as a page from before hideSite asks for it
            if (!site.isHidden()) {
                hiddenByMoves.forget(mapId, site.getId()); // one left by a move that was not saved
            }
            site.setHidden(true);
        }
        fill(site, wanted);
        // A map deleted in the meantime is none, rather than a reason to lose what was written.
        site.setLocalMapId(wanted.localMapId() == null || wanted.localMapId().equals(mapId)
                || maps.findByIdAndSessionId(wanted.localMapId(), sessionId).isEmpty() ? null : wanted.localMapId());
        return saved(land, grid, site, people, before);
    }

    /** A site new to the map, or put back on it, in the hex wanted; not saved yet, nor with its name and texts. */
    private TravelSite added(UUID sessionId, TravelMap land, TravelGrid grid, List<TravelSite> onMap,
                             TravelSiteDto wanted, boolean isNew) {
        UUID mapId = land.getMapId();
        // Looked for again last: one put back meanwhile is let go of only when it is there.
        if (sites.existsById(wanted.id()) || removed.isKeptElsewhere(mapId, wanted.id())
                || sites.existsById(wanted.id())) {
            throw Errors.badRequest("Site already exists");
        }
        boolean kept = removed.isKept(mapId, wanted.id());
        if (!kept) {
            limits.requireRoom(Limit.SITES_PER_MAP, onMap.size(), 1);
        } else if (onMap.size() >= MAX_SITES) { // one put back finds room for as long as there can be any
            throw tooManySites();
        }
        requireFree(onMap, wanted.hex(), wanted.id());
        TravelSite site = new TravelSite(wanted.id(), sessionId, mapId);
        put(site, grid, wanted.hex(), wanted.place());
        // Whoever puts it back may not have heard yet that it was hidden when it went; and nobody may have heard that the
        // players have explored the hex: as when it is moved, they are shown there only what they knew.
        boolean explored = land.isExplored(site.getHex());
        boolean shown = isNew && !kept ? !explored : removed.mayBeShownAgain(mapId, wanted.id(), explored);
        site.setHidden(wanted.hidden() || !shown);
        return site;
    }

    /**
     * GM only: puts a site in another hex, or at another place in its own. That never shows the players one they did not
     * know: in a hex they have explored it is hidden then, until the GM shows it (the client hides it as well, but may
     * not know yet what is explored). Taking such a move back shows it again where they have not explored, unless a GM
     * has hidden or shown it since.
     */
    public @NonNull BoardEvent moveSite(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveSiteCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelGrid grid = land.grid(map.getGridShape());
        TravelSite site = BoardValidation.requireOnMap(sites, cmd.siteId(), mapId, "Site");
        requireFree(sites.findByMapIdOrderByCreatedAt(mapId), cmd.hex(), site.getId());
        PartyPlayers.InParties people = players.of(land);
        TravelKnowledge before = TravelKnowledge.of(land, grid, List.of(), List.of(site), people);
        put(site, grid, cmd.hex(), cmd.place());
        if (land.isExplored(site.getHex())) {
            if (before.sites().isEmpty() && !site.isHidden()) {
                site.setHidden(true);
                hiddenByMoves.add(mapId, site.getId());
            }
        } else if (cmd.unhide() && hiddenByMoves.contains(mapId, site.getId())) {
            site.setHidden(false);
            hiddenByMoves.forget(mapId, site.getId());
        }
        return saved(land, grid, site, people, before);
    }

    /** GM only: whether the players do not know of a site, even in a hex they have explored. */
    public @NonNull BoardEvent hideSite(ParticipantPrincipal actor, UUID sessionId, UUID mapId, HideSiteCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelGrid grid = land.grid(map.getGridShape());
        TravelSite site = BoardValidation.requireOnMap(sites, cmd.siteId(), mapId, "Site");
        PartyPlayers.InParties people = players.of(land);
        TravelKnowledge before = TravelKnowledge.of(land, grid, List.of(), List.of(site), people);
        site.setHidden(cmd.hidden());
        hiddenByMoves.forget(mapId, site.getId()); // from now on it is as this GM wants it
        return saved(land, grid, site, people, before);
    }

    private BoardEvent saved(TravelMap land, TravelGrid grid, TravelSite site,
                             PartyPlayers.InParties people,
                             TravelKnowledge before) {
        sites.save(site);
        return changed(site.getMapId(), TravelChange.builder().sites(List.of(TravelSiteDto.from(site))).build(),
                TravelKnowledge.of(land, grid, List.of(), List.of(site), people).since(before).build());
    }

    /** Refuses a hex that another site than the one with the id is in. */
    private static void requireFree(List<TravelSite> onMap, int hex, UUID siteId) {
        if (onMap.stream().anyMatch(s -> s.getHex() == hex && !s.getId().equals(siteId))) {
            throw Errors.badRequest("There is a site in that hex already");
        }
    }

    /** GM only: takes a site off the map; saving it again with its id puts it back. */
    public @NonNull BoardEvent removeSite(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                          RemoveSiteCommand cmd) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        TravelMap land = require(mapId);
        TravelGrid grid = land.grid(map.getGridShape());
        TravelSite site = BoardValidation.requireOnMap(sites, cmd.siteId(), mapId, "Site");
        PartyPlayers.InParties people = players.of(land);
        TravelKnowledge before = TravelKnowledge.of(land, grid, List.of(), List.of(site), people);
        removed.keep(mapId, site, !before.sites().isEmpty());
        hiddenByMoves.forget(mapId, site.getId());
        sites.delete(site);
        return changed(mapId, TravelChange.builder().sitesGone(List.of(site.getId())).build(),
                TravelKnowledge.of(land, grid, List.of(), List.of(), people).since(before).build());
    }

    /** The change as the GMs are told of it and as the players are, who hear nothing of one that is nothing to them. */
    static @NonNull BoardEvent changed(UUID mapId, TravelChange change, TravelChange players) {
        return BoardEvent.travelChanged(mapId, change, players.equals(NOTHING) ? null : players);
    }

    /** What of the map goes into a file: all of it but the players' suggestions, which are of the moment. */
    @Nullable TravelDto forArchive(GameMap map) {
        TravelDto all = dto(map, true);
        return all == null ? null : new TravelDto(all.columns(), all.rows(), all.terrain(), all.vegetation(),
                all.altitude(), all.lines(), all.explored(), null, all.sites(), all.rules(), all.times(), null,
                all.sideRoads(), all.painted(), all.picture(), all.parties());
    }

    /** What is on the map, all of it or as the players know it; null for a map that is not a travel map. */
    @Transactional(readOnly = true)
    public @Nullable TravelDto dto(GameMap map, boolean seesAll) {
        TravelMap land = map.isTravel() ? lands.findById(map.getId()).orElse(null) : null;
        if (land == null) {
            return null;
        }
        List<TravelSite> onMap = sites.findByMapIdOrderByCreatedAt(map.getId());
        if (seesAll) {
            return new TravelDto(land.getColumns(), land.getRows(), land.getTerrain().clone(),
                    land.getVegetation().clone(), land.getAltitude().clone(), land.getLines().clone(),
                    land.getExplored().clone(), null, onMap.stream().map(TravelSiteDto::from).toList(),
                    map.getTravelRules(), null, suggestions.on(map.getId()), land.getSideRoads().clone(),
                    land.getPainted().clone(), land.getPicture(),
                    land.getParties().stream().map(TravelPartyDto::from).toList());
        }
        TravelGrid grid = land.grid(map.getGridShape());
        PartyPlayers.InParties people = players.of(land);
        TravelKnowledge known = TravelKnowledge.of(land, grid, List.of(), onMap, people);
        TravelHexes hexes = TravelKnowledge.whole(land, grid);
        return new TravelDto(land.getColumns(), land.getRows(), hexes.terrain(), hexes.vegetation(), hexes.altitude(),
                hexes.lines(), land.getExplored().clone(), null, List.copyOf(known.sites().values()), null,
                map.getTravelRules().times(), suggestions.on(map.getId()), hexes.sideRoads(), null, null,
                List.copyOf(known.parties().values()));
    }

    /**
     * Makes {@code map} a travel map with the land of an archive, checked as when it is painted. The map is still to be
     * saved, and the land after it. {@code explored} may be missing (null): then nothing is; so may the parties. The one
     * the land is painted over is {@code pictureId}, and {@code pictures} has those of the parties, the archive's own having
     * other ids here.
     */
    static @NonNull TravelMap imported(GameMap map, @Nullable TravelDto from, @Nullable UUID pictureId,
                                       TravelParties.Pictures pictures) {
        if (from == null) {
            throw Errors.badRequest("The travel map \"" + map.getName() + "\" lacks its land");
        }
        TravelGrid grid = requireGrid(new TravelGrid(map.getGridShape(), from.columns(), from.rows()));
        if (from.terrain() == null || from.vegetation() == null || from.altitude() == null || from.lines() == null) {
            throw Errors.badRequest("The travel map \"" + map.getName() + "\" lacks a part of its land");
        }
        byte[] sideRoads = from.sideRoads() == null ? new byte[TravelMap.SIDE_ROAD_BYTES * grid.size()]
                : from.sideRoads();
        requireLayers(grid.size(), from.terrain(), from.vegetation(), from.altitude(), from.lines(), sideRoads, null);
        byte[] explored = from.explored() == null ? new byte[(grid.size() + 7) / 8] : from.explored();
        byte[] painted = from.painted() == null ? filled(new byte[(grid.size() + 7) / 8]) : from.painted();
        if (explored.length != (grid.size() + 7) / 8 || painted.length != explored.length) {
            throw wrongLength();
        }
        TravelMap land = new TravelMap(map.getId(), from.columns(), from.rows(), from.terrain(), from.vegetation(),
                from.altitude(), from.lines(), explored, painted, sideRoads,
                new ArrayList<>(TravelParties.imported(map.getId(), partiesOf(from), grid.size(), pictures)),
                pictureId == null ? null : placed(from.picture().showing(pictureId)));
        for (int hex = 0; hex < grid.size(); hex++) {
            land.getLines()[hex] = onTheMap(grid, hex, land.getLines()[hex]);
            TravelMap.putSideRoads(sideRoads, hex, sidesOnTheMap(grid, hex, TravelMap.sideRoadsAt(sideRoads, hex)));
        }
        map.becomeTravelMap(grid);
        map.setTravelRules(from.rules() == null ? TravelRules.DEFAULT : checked(from.rules()));
        return land;
    }

    /** The parties of an archive's travel map: the one it has when it was made while there was no more. */
    static @NonNull List<TravelPartyDto> partiesOf(TravelDto from) {
        if (from.parties() != null && !from.parties().isEmpty()) {
            return from.parties();
        }
        return List.of(from.party() != null ? from.party()
                : new TravelPartyDto(null, null, null, TravelMap.THE_PARTY, null, false, null, null));
    }

    /** All the bits set. */
    private static byte[] filled(byte[] bits) {
        Arrays.fill(bits, (byte) 0xff);
        return bits;
    }

    /**
     * Adds the sites of an archive's travel map to the map {@code land} is of, checked as when they are saved on the
     * board, without the maps they lead to: {@link #linkSites} adds those when all the maps are there.
     */
    void addSites(UUID sessionId, TravelGrid grid, UUID mapId, List<TravelSiteDto> from) {
        if (from.size() > MAX_SITES) {
            throw tooManySites();
        }
        Set<Integer> taken = new HashSet<>();
        for (TravelSiteDto wanted : from) {
            if (wanted == null || !taken.add(wanted.hex())) {
                throw Errors.badRequest("A site is missing, or there are two in one hex");
            }
            TravelSite site = new TravelSite(UUID.randomUUID(), sessionId, mapId);
            put(site, grid, wanted.hex(), wanted.place());
            fill(site, wanted);
            site.setHidden(wanted.hidden());
            sites.save(site);
        }
    }

    /** Has the sites of an archive's map lead to the maps they did there: {@code mapIds} are the new ids by the old. */
    void linkSites(UUID mapId, List<TravelSiteDto> from, Map<UUID, UUID> mapIds) {
        Map<Integer, UUID> localMaps = new HashMap<>();
        from.forEach(site -> {
            UUID localMap = site.localMapId() == null ? null : mapIds.get(site.localMapId());
            if (localMap != null && !localMap.equals(mapId)) {
                localMaps.put(site.hex(), localMap);
            }
        });
        for (TravelSite site : localMaps.isEmpty() ? List.<TravelSite>of() : sites.findByMapIdOrderByCreatedAt(mapId)) {
            if (localMaps.containsKey(site.getHex())) {
                site.setLocalMapId(localMaps.get(site.getHex()));
                sites.save(site);
            }
        }
    }

    /**
     * Refuses texts longer than is taken now. What the site had {@code before}, or had when it was taken off the map, may
     * stay as long as it was.
     */
    private void requireLengths(TravelSiteDto wanted, SiteLengths before) {
        limits.requireLength(Limit.TITLE_LENGTH, "A site's name", VisibleText.cleaned(wanted.name()), before.name());
        limits.requireLength(Limit.NOTE_TEXT_LENGTH, "A site's text", BoardValidation.noteText(wanted.playerText()),
                before.playerText());
        limits.requireLength(Limit.NOTE_TEXT_LENGTH, "A site's text", BoardValidation.noteText(wanted.gmText()),
                before.gmText());
    }

    /** Puts the site in a hex, at a place in it (null: its middle), both checked. */
    private static void put(TravelSite site, TravelGrid grid, int hex, @Nullable Integer wanted) {
        int place = wanted == null ? TravelSite.MIDDLE : wanted;
        requireBetween(place, TravelSite.MIDDLE, TravelSite.LAST_CORNER, "A site is in the middle of its hex or at a corner");
        site.setHex(requireHex(grid, hex));
        site.setPlace(place);
    }

    /** Gives the site what is wanted of its kind, name and texts, checked. */
    private static void fill(TravelSite site, TravelSiteDto wanted) {
        if (wanted.type() == null) {
            throw Errors.badRequest("What kind of site it is is missing");
        }
        site.setType(wanted.type());
        site.setName(named(wanted.name(), wanted.type().label(), BoardValidation.MAX_NOTE_TITLE, "A site's name"));
        site.setPlayerText(BoardValidation.noteText(wanted.playerText()));
        site.setGmText(BoardValidation.noteText(wanted.gmText()));
    }

    /** The name as people see it ({@link VisibleText}), or {@code otherwise} for none; refused when over {@code most}. */
    static String named(@Nullable String name, String otherwise, int most, String what) {
        String cleaned = VisibleText.cleaned(name);
        if (cleaned.length() > most) {
            throw Errors.badRequest(what + " can be at most " + most + " characters");
        }
        return cleaned.isEmpty() ? otherwise : cleaned;
    }

    private static TravelRules checked(TravelRules rules) {
        if (rules.exploredAround() < 0 || rules.exploredAround() > TravelRules.MAX_EXPLORED_AROUND) {
            throw Errors.badRequest("At most " + TravelRules.MAX_EXPLORED_AROUND + " hexes around the party are explored");
        }
        TravelTimes times = rules.times();
        requireBetween(times.hexMinutes(), 1, TravelTimes.MAX_MINUTES, "A hex takes from 1 minute to a week");
        requireBetween(times.waterMinutes(), 1, TravelTimes.MAX_MINUTES, "A hex takes from 1 minute to a week");
        requireBetween(times.hexKm(), 1, TravelTimes.MAX_KM, "A hex is from 1 to " + TravelTimes.MAX_KM + " km");
        Stream.concat(times.terrain().values().stream(), times.vegetation().values().stream())
                .forEach(percent -> requireBetween(percent, TravelTimes.MIN_PERCENT, TravelTimes.MAX_PERCENT,
                        "A terrain or vegetation takes from a tenth to ten times the time of a plain hex"));
        requireEncounters(rules.encounters());
        return rules;
    }

    private static void requireEncounters(List<TravelEncounter> encounters) {
        for (int i = 0; i < encounters.size(); i++) {
            TravelEncounter encounter = encounters.get(i);
            requireBetween(encounter.percent(), 1, 100, "An encounter is from 1 to 100 percent likely");
            if (encounter.terrain() != null && encounter.vegetation() != null) {
                throw Errors.badRequest("An encounter is for a terrain or for what grows there, not both");
            }
            // One for each kind of hex, so there are never more than there are kinds.
            if (encounters.subList(0, i).stream().anyMatch(encounter::samePlace)) {
                throw Errors.badRequest("There is an encounter for those hexes already");
            }
            if ((encounter.projectId() == null) != (encounter.table() == null)) {
                throw Errors.badRequest("An encounter's table needs its table project");
            }
            if (encounter.table() != null && encounter.table().length() > MAX_TABLE_NAME) {
                throw Errors.badRequest("A table's name is at most " + MAX_TABLE_NAME + " characters");
            }
        }
    }

    private static void requireBetween(int value, int least, int most, String message) {
        if (value < least || value > most) {
            throw Errors.badRequest(message);
        }
    }

    private static @NonNull RuntimeException tooManySites() {
        return Errors.badRequest("A travel map has at most " + MAX_SITES + " sites");
    }

    private static int requireHex(TravelGrid grid, int hex) {
        if (hex < 0 || hex >= grid.size()) {
            throw Errors.badRequest("That hex is not on the map");
        }
        return hex;
    }

    private TravelMap require(UUID mapId) {
        return lands.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
    }

    private static void requireHexes(TravelGrid grid, TravelHexes painted) {
        requireOnMap(grid, painted.hexes());
        requireLayers(painted.hexes().size(), painted.terrain(), painted.vegetation(), painted.altitude(),
                painted.lines(), painted.sideRoads(), painted.painted());
    }

    /** Refuses a list of hexes that is empty, has one twice or one that is not on the map. */
    private static void requireOnMap(TravelGrid grid, @Nullable List<Integer> hexes) {
        if (hexes == null || hexes.isEmpty() || hexes.size() > grid.size()) {
            throw Errors.badRequest("Which hexes is missing");
        }
        BitSet given = new BitSet(grid.size());
        for (Integer hex : hexes) {
            if (hex == null || hex < 0 || hex >= grid.size() || given.get(hex)) {
                throw Errors.badRequest("A hex is not on the map, or given twice");
            }
            given.set(hex);
        }
    }

    /** Refuses layers (null: not given) that do not have a value the map can hold for each of {@code count} hexes. */
    private static void requireLayers(int count, byte @Nullable [] terrain, byte @Nullable [] vegetation,
                                      byte @Nullable [] altitude, byte @Nullable [] lines,
                                      byte @Nullable [] sideRoads, byte @Nullable [] painted) {
        if (terrain != null && terrain.length != count || vegetation != null && vegetation.length != count
                || altitude != null && altitude.length != 2 * count || lines != null && lines.length != count
                || sideRoads != null && sideRoads.length != TravelMap.SIDE_ROAD_BYTES * count || painted != null && painted.length != count) {
            throw wrongLength();
        }
        for (int i = 0; i < count; i++) {
            if (terrain != null && !TravelTerrain.known(terrain[i])) {
                throw Errors.badRequest("Unknown terrain");
            }
            if (vegetation != null && !TravelVegetation.known(vegetation[i])) {
                throw Errors.badRequest("Unknown vegetation");
            }
            if (altitude != null) {
                short meters = TravelMap.altitudeAt(altitude, i);
                if (meters != TravelMap.USUAL_ALTITUDE && Math.abs(meters) > TravelMap.MAX_ALTITUDE) {
                    throw Errors.badRequest("A hex is at most " + TravelMap.MAX_ALTITUDE + " m above or below the sea");
                }
            }
        }
    }

    private static @NonNull RuntimeException wrongLength() {
        return Errors.badRequest("The hexes and their values do not match");
    }

    /** The hex's rivers and roads without those that would lead off the map. */
    private static byte onTheMap(TravelGrid grid, int hex, byte lines) {
        int kept = 0;
        for (int direction = 0; direction < TravelGrid.DIRECTIONS.size(); direction++) {
            if (grid.next(hex, direction) >= 0) {
                kept |= 0b1001 << direction;
            }
        }
        return (byte) (lines & kept);
    }

    /** The roads inside the hex without those along the map's edge, past which there is no hex. */
    private static int sidesOnTheMap(TravelGrid grid, int hex, int sideRoads) {
        int off = 0;
        for (int side = 0; side < TravelGrid.SIDES; side++) {
            if (grid.next(hex, side) < 0) {
                off |= 0x0101 << side; // both halves of it
            }
        }
        return sideRoads & ~off;
    }

    /** What was painted, as it is stored now: rivers and roads that led off the map are not. */
    private static @NonNull TravelHexes stored(TravelMap land, List<Integer> hexes, TravelHexes painted) {
        return new TravelHexes(hexes, painted.terrain(), painted.vegetation(), painted.altitude(),
                painted.lines() == null ? null : valuesOf(land.getLines(), hexes),
                painted.sideRoads() == null ? null : sideRoadsOf(land, hexes), painted.painted());
    }

    private static byte[] sideRoadsOf(TravelMap land, List<Integer> hexes) {
        byte[] values = new byte[TravelMap.SIDE_ROAD_BYTES * hexes.size()];
        for (int i = 0; i < hexes.size(); i++) {
            TravelMap.putSideRoads(values, i, TravelMap.sideRoadsAt(land.getSideRoads(), hexes.get(i)));
        }
        return values;
    }

    private static byte[] valuesOf(byte[] layer, List<Integer> hexes) {
        byte[] values = new byte[hexes.size()];
        for (int i = 0; i < values.length; i++) {
            values[i] = layer[hexes.get(i)];
        }
        return values;
    }
}
