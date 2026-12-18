package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.VttDocument;
import se.eris.rrpg.remoterpg.dto.VttDocument.Point;
import se.eris.rrpg.remoterpg.dto.VttDocument.Portal;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * A map for a Universal VTT file: its size, walls, doors, windows and what blocks the view. The format has no objects: the
 * client paints them into the picture, which it makes, as the server does not read every kind of picture.
 */
@Service
public class VttExportService {

    private final BoardAccess access;
    private final WallRepository walls;
    private final MapObjectRepository objects;

    public VttExportService(BoardAccess access, WallRepository walls, MapObjectRepository objects) {
        this.access = access;
        this.walls = walls;
        this.objects = objects;
    }

    /**
     * GM only: the map, with what belongs to hidden objects only if {@code hidden} is set, or if they show nothing
     * anyway, as the obstacles of an imported file, which its picture shows. A part of a square at the edge counts as a
     * whole one. The lights of hidden objects shine all the same. Secret doors the players have not found are walls, as
     * the format has none.
     */
    @Transactional(readOnly = true)
    public @NonNull VttDocument export(ParticipantPrincipal actor, UUID sessionId, UUID mapId, boolean hidden) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        List<MapObject> all = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId);
        List<MapObject> shown = all.stream()
                .filter(object -> hidden || object.isRevealed() || object.showsNothing()).toList();
        Set<UUID> shownIds = shown.stream().map(MapObject::getId).collect(Collectors.toSet());
        List<Segment> plain = new ArrayList<>();
        List<Portal> portals = new ArrayList<>();
        for (Wall wall : walls.findByMapIdOrderByCreatedAt(mapId)) {
            if (wall.getObjectId() != null && !shownIds.contains(wall.getObjectId())) {
                continue;
            }
            if (wall.getKind() == WallKind.WALL || wall.getKind() == WallKind.SECRET_DOOR && !wall.isRevealed()) {
                plain.add(new Segment(wall.getX1(), wall.getY1(), wall.getX2(), wall.getY2()));
            } else {
                portals.add(portal(map, wall));
            }
        }
        return new VttDocument(VttDocument.FORMAT,
                new VttDocument.Resolution(new Point(0, 0), new Point(Math.ceilDiv(map.getWorldWidth(), SQUARE),
                        Math.ceilDiv(map.getWorldHeight(), SQUARE))),
                VttLines.joined(plain).stream().map(line -> points(map, line)).toList(),
                shown.stream().filter(object -> object.isBlocksVision() && !object.isDarkness())
                        .map(object -> closed(points(map, object.outline(SQUARE)))).toList(),
                portals, all.stream().filter(object -> object.getLight() != null && object.getLight().lit())
                        .map(object -> lamp(map, object)).toList(),
                new VttDocument.Environment(map.isBakedLighting(), "ff" + (map.isDark()
                        ? map.getAmbientLight().substring(1) : "ffffff")), "RemoteRPG");
    }

    private static VttDocument.@NonNull Lamp lamp(GameMap map, MapObject object) {
        Light light = object.getLight();
        return new VttDocument.Lamp(point(map, object.getX(), object.getY()), light.range(), light.intensity(),
                "ff" + light.color().substring(1), light.shadows());
    }

    /** A window can be looked through in the format whether it is open or not, a door never. */
    private static @NonNull Portal portal(GameMap map, Wall wall) {
        return new Portal(point(map, (wall.getX1() + wall.getX2()) / 2, (wall.getY1() + wall.getY2()) / 2),
                List.of(point(map, wall.getX1(), wall.getY1()), point(map, wall.getX2(), wall.getY2())),
                Math.atan2(wall.getY2() - wall.getY1(), wall.getX2() - wall.getX1()),
                wall.getKind() != WallKind.WINDOW, false);
    }

    private static @NonNull List<Point> points(GameMap map, double[] line) {
        return IntStream.range(0, line.length / 2).mapToObj(i -> point(map, line[2 * i], line[2 * i + 1])).toList();
    }

    private static List<Point> closed(List<Point> outline) {
        List<Point> ring = new ArrayList<>(outline);
        ring.add(outline.getFirst());
        return ring;
    }

    /** A place on the board in squares from its top left corner, to a hundredth of a pixel. */
    private static @NonNull Point point(GameMap map, double x, double y) {
        return new Point(squares(x - map.getOriginX()), squares(y - map.getOriginY()));
    }

    private static double squares(double pixels) {
        return Math.round(pixels / SQUARE * 10_000) / 10_000.0;
    }
}
