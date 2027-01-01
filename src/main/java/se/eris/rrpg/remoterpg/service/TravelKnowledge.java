package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.TravelGrid;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.domain.TravelSite;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.dto.TravelPartyDto;
import se.eris.rrpg.remoterpg.dto.TravelSiteDto;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * What the players know of some hexes and sites of a travel map at one moment: nothing of a hex they have not explored
 * but the rivers and roads it shares with one they have, and of the sites and the NPCs' parties those not hidden
 * in the hexes they have; of their own parties they always know. This
 * is the one place that says so; taken before a change and after it, the two tell what the players learn of the change.
 */
record TravelKnowledge(Map<Integer, View> hexes, Map<UUID, TravelSiteDto> sites, Map<UUID, TravelPartyDto> parties) {

    /** {@code people}: who is in the parties (see {@link PartyPlayers}). */
    static @NonNull TravelKnowledge of(TravelMap land, TravelGrid grid, Collection<Integer> hexes,
                                       Collection<TravelSite> sites, PartyPlayers.InParties people) {
        Map<Integer, View> known = new LinkedHashMap<>();
        for (int hex : hexes) {
            known.put(hex, View.of(land, grid, hex));
        }
        Map<UUID, TravelSiteDto> knownSites = new LinkedHashMap<>();
        for (TravelSite site : sites) {
            if (!site.isHidden() && land.isExplored(site.getHex())) {
                knownSites.put(site.getId(), TravelSiteDto.from(site).forPlayers());
            }
        }
        return new TravelKnowledge(known, knownSites, ofParties(land, people).parties);
    }

    /** What they know of the parties alone. */
    static @NonNull TravelKnowledge ofParties(TravelMap land, PartyPlayers.InParties people) {
        Map<UUID, TravelPartyDto> known = new LinkedHashMap<>();
        for (TravelParty party : land.getParties()) {
            if (party.ofPlayers() || !party.hidden() && party.hex() != null && land.isExplored(party.hex())) {
                known.put(party.id(), TravelPartyDto.forPlayers(party, people.players(), people.shown()));
            }
        }
        return new TravelKnowledge(Map.of(), Map.of(), known);
    }

    /** What is other than it was {@code before}, of the same hexes and sites (one of which may have come or gone). */
    TravelChange.@NonNull TravelChangeBuilder since(TravelKnowledge before) {
        Map<Integer, View> changed = new LinkedHashMap<>(hexes);
        changed.entrySet().removeIf(hex -> hex.getValue().equals(before.hexes.get(hex.getKey())));
        List<TravelSiteDto> learned = sites.values().stream()
                .filter(site -> !site.equals(before.sites.get(site.id()))).toList();
        List<UUID> gone = before.sites.keySet().stream().filter(id -> !sites.containsKey(id)).toList();
        List<TravelPartyDto> partiesLearned = parties.values().stream()
                .filter(party -> !party.equals(before.parties.get(party.id()))).toList();
        List<UUID> partiesGone = before.parties.keySet().stream().filter(id -> !parties.containsKey(id)).toList();
        return TravelChange.builder()
                .parties(partiesLearned.isEmpty() ? null : partiesLearned)
                .partiesGone(partiesGone.isEmpty() ? null : partiesGone)
                .hexes(changed.isEmpty() ? null : values(changed))
                .sites(learned.isEmpty() ? null : learned)
                .sitesGone(gone.isEmpty() ? null : gone);
    }

    /**
     * What the players know of every hex of the map, in the hexes' order, without naming them: worked out for each player
     * who loads the board, so with nothing made for a hex.
     */
    static @NonNull TravelHexes whole(TravelMap land, TravelGrid grid) {
        int count = grid.size();
        byte[] terrain = new byte[count];
        byte[] vegetation = new byte[count];
        byte[] altitude = new byte[2 * count];
        byte[] lines = new byte[count];
        byte[] sideRoads = new byte[TravelMap.SIDE_ROAD_BYTES * count];
        for (int hex = 0; hex < count; hex++) {
            boolean explored = land.isExplored(hex);
            if (explored) {
                terrain[hex] = land.getTerrain()[hex];
                vegetation[hex] = land.getVegetation()[hex];
                TravelMap.putSideRoads(sideRoads, hex, TravelMap.sideRoadsAt(land.getSideRoads(), hex));
            }
            TravelMap.putAltitude(altitude, hex,
                    explored ? TravelMap.altitudeAt(land.getAltitude(), hex) : TravelMap.USUAL_ALTITUDE);
            lines[hex] = land.linesSeen(grid, hex);
        }
        return new TravelHexes(List.of(), terrain, vegetation, altitude, lines, sideRoads, null);
    }

    private static @NonNull TravelHexes values(Map<Integer, View> hexes) {
        int count = hexes.size();
        byte[] terrain = new byte[count];
        byte[] vegetation = new byte[count];
        byte[] altitude = new byte[2 * count];
        byte[] lines = new byte[count];
        byte[] sideRoads = new byte[TravelMap.SIDE_ROAD_BYTES * count];
        int i = 0;
        for (View view : hexes.values()) {
            terrain[i] = view.terrain;
            vegetation[i] = view.vegetation;
            TravelMap.putAltitude(altitude, i, view.altitude);
            lines[i] = view.lines;
            TravelMap.putSideRoads(sideRoads, i, view.sideRoads);
            i++;
        }
        return new TravelHexes(new ArrayList<>(hexes.keySet()), terrain, vegetation, altitude, lines, sideRoads,
                null);
    }

    /** What the players know of one hex. */
    record View(byte terrain, byte vegetation, short altitude, byte lines, int sideRoads) {

        static @NonNull View of(TravelMap land, TravelGrid grid, int hex) {
            byte lines = land.linesSeen(grid, hex);
            return land.isExplored(hex)
                    ? new View(land.getTerrain()[hex], land.getVegetation()[hex],
                            TravelMap.altitudeAt(land.getAltitude(), hex), lines,
                            TravelMap.sideRoadsAt(land.getSideRoads(), hex))
                    : new View((byte) 0, (byte) 0, TravelMap.USUAL_ALTITUDE, lines, 0);
        }
    }
}
