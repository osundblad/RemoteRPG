package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.TravelGrid;
import se.eris.rrpg.remoterpg.domain.TravelMap;
import se.eris.rrpg.remoterpg.domain.TravelTerrain;
import se.eris.rrpg.remoterpg.domain.TravelVegetation;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.NewTravelMap;
import se.eris.rrpg.remoterpg.dto.TravelDto;
import se.eris.rrpg.remoterpg.dto.TravelHexes;
import se.eris.rrpg.remoterpg.repository.TravelMapRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.BitSet;
import java.util.List;
import java.util.UUID;

/** The land on the campaigns' travel maps: painted by the GM, and known to the players hex by hex as they explore it. */
@Service
@Transactional
public class TravelMaps {

    private final TravelMapRepository lands;
    private final BoardAccess access;

    public TravelMaps(TravelMapRepository lands, BoardAccess access) {
        this.lands = lands;
        this.access = access;
    }

    /** Makes the new map {@code map} a travel map; it is still to be saved, and its land after it. */
    static @NonNull TravelMap blank(GameMap map, NewTravelMap wanted) {
        if (wanted.shape() == null || wanted.terrain() == null) {
            throw Errors.badRequest("A travel map needs its hexes' shape and a terrain to begin with");
        }
        map.becomeTravelMap(requireGrid(new TravelGrid(wanted.shape(), wanted.columns(), wanted.rows())));
        return TravelMap.blank(map.getId(), wanted.columns(), wanted.rows(), wanted.terrain());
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
        List<View> before = hexes.stream().map(hex -> View.of(land, grid, hex)).toList();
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
        }
        lands.save(land);
        List<Integer> changed = new ArrayList<>();
        List<View> after = new ArrayList<>();
        for (int i = 0; i < hexes.size(); i++) {
            View now = View.of(land, grid, hexes.get(i));
            if (!now.equals(before.get(i))) {
                changed.add(hexes.get(i));
                after.add(now);
            }
        }
        return BoardEvent.travelPainted(mapId, stored(land, hexes, painted),
                changed.isEmpty() ? null : View.hexes(changed, after));
    }

    /** What is on the map, all of it or as the players know it; null for a map that is not a travel map. */
    @Transactional(readOnly = true)
    public @Nullable TravelDto dto(GameMap map, boolean seesAll) {
        TravelMap land = map.isTravel() ? lands.findById(map.getId()).orElse(null) : null;
        if (land == null) {
            return null;
        }
        if (seesAll) {
            return new TravelDto(land.getColumns(), land.getRows(), land.getTerrain().clone(),
                    land.getVegetation().clone(), land.getAltitude().clone(), land.getLines().clone(),
                    land.getExplored().clone());
        }
        TravelGrid grid = land.grid(map.getGridShape());
        List<Integer> all = new ArrayList<>(grid.size());
        List<View> views = new ArrayList<>(grid.size());
        for (int hex = 0; hex < grid.size(); hex++) {
            all.add(hex);
            views.add(View.of(land, grid, hex));
        }
        TravelHexes known = View.hexes(all, views);
        return new TravelDto(land.getColumns(), land.getRows(), known.terrain(), known.vegetation(), known.altitude(),
                known.lines(), land.getExplored().clone());
    }

    /**
     * Makes {@code map} a travel map with the land of an archive, checked as when it is painted. The map is still to be
     * saved, and the land after it. {@code explored} may be missing (null): then nothing is.
     */
    static @NonNull TravelMap imported(GameMap map, @Nullable TravelDto from) {
        if (from == null) {
            throw Errors.badRequest("The travel map \"" + map.getName() + "\" lacks its land");
        }
        TravelGrid grid = requireGrid(new TravelGrid(map.getGridShape(), from.columns(), from.rows()));
        if (from.terrain() == null || from.vegetation() == null || from.altitude() == null || from.lines() == null) {
            throw Errors.badRequest("The travel map \"" + map.getName() + "\" lacks a part of its land");
        }
        requireLayers(grid.size(), from.terrain(), from.vegetation(), from.altitude(), from.lines());
        byte[] explored = from.explored() == null ? new byte[(grid.size() + 7) / 8] : from.explored();
        if (explored.length != (grid.size() + 7) / 8) {
            throw wrongLength();
        }
        TravelMap land = new TravelMap(map.getId(), from.columns(), from.rows(), from.terrain(), from.vegetation(),
                from.altitude(), from.lines(), explored);
        for (int hex = 0; hex < grid.size(); hex++) {
            land.getLines()[hex] = onTheMap(grid, hex, land.getLines()[hex]);
        }
        map.becomeTravelMap(grid);
        return land;
    }

    private TravelMap require(UUID mapId) {
        return lands.findById(mapId).orElseThrow(() -> Errors.notFound("Map not found"));
    }

    private static void requireHexes(TravelGrid grid, TravelHexes painted) {
        List<Integer> hexes = painted.hexes();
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
        requireLayers(hexes.size(), painted.terrain(), painted.vegetation(), painted.altitude(), painted.lines());
    }

    /** Refuses layers (null: not given) that do not have a value the map can hold for each of {@code count} hexes. */
    private static void requireLayers(int count, byte @Nullable [] terrain, byte @Nullable [] vegetation,
                                      byte @Nullable [] altitude, byte @Nullable [] lines) {
        if (terrain != null && terrain.length != count || vegetation != null && vegetation.length != count
                || altitude != null && altitude.length != 2 * count || lines != null && lines.length != count) {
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

    /** What was painted, as it is stored now: rivers and roads that led off the map are not. */
    private static @NonNull TravelHexes stored(TravelMap land, List<Integer> hexes, TravelHexes painted) {
        byte[] lines = null;
        if (painted.lines() != null) {
            lines = new byte[hexes.size()];
            for (int i = 0; i < lines.length; i++) {
                lines[i] = land.getLines()[hexes.get(i)];
            }
        }
        return new TravelHexes(hexes, painted.terrain(), painted.vegetation(), painted.altitude(), lines);
    }

    /** What the players know of a hex: nothing of one they have not explored but the lines it shares with one they have. */
    private record View(byte terrain, byte vegetation, short altitude, byte lines) {

        static @NonNull View of(TravelMap land, TravelGrid grid, int hex) {
            byte lines = land.linesSeen(grid, hex);
            return land.isExplored(hex)
                    ? new View(land.getTerrain()[hex], land.getVegetation()[hex],
                            TravelMap.altitudeAt(land.getAltitude(), hex), lines)
                    : new View((byte) 0, (byte) 0, TravelMap.USUAL_ALTITUDE, lines);
        }

        static @NonNull TravelHexes hexes(List<Integer> hexes, List<View> views) {
            int count = hexes.size();
            byte[] terrain = new byte[count];
            byte[] vegetation = new byte[count];
            byte[] altitude = new byte[2 * count];
            byte[] lines = new byte[count];
            for (int i = 0; i < count; i++) {
                View view = views.get(i);
                terrain[i] = view.terrain;
                vegetation[i] = view.vegetation;
                TravelMap.putAltitude(altitude, i, view.altitude);
                lines[i] = view.lines;
            }
            return new TravelHexes(hexes, terrain, vegetation, altitude, lines);
        }
    }
}
