package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Puts the PCs and NPCs of a map into its grid when the GM changes the grid's shape: each goes where its map's
 * placement puts it ({@link TokenSnap#snap(GridShape, double, double, double)}), or, when another one already took any
 * of those squares or hexes, to the nearest place where it fits. The big ones go first, so they keep their places.
 */
public final class GridPlacement {

    /** How many rings of places around its own one a token is tried in before it stays where it would land. */
    private static final int RINGS = 6;

    private GridPlacement() {
    }

    /** A PC or NPC on the map: its id, where its center is, and its size (see {@link TokenSize}). */
    public record Piece(UUID id, double x, double y, double size) {
    }

    /** The big ones first, then from the top left, so the same pieces always settle the same way. */
    private static final Comparator<Piece> ORDER = Comparator.comparingDouble(Piece::size).reversed()
            .thenComparingDouble(Piece::y).thenComparingDouble(Piece::x).thenComparing(Piece::id);

    /**
     * Where the pieces go on a grid of {@code shape} under {@code snap}: the new center of each one that moves, in the
     * order they were placed; none when tokens may go anywhere.
     */
    public static Map<UUID, BoardPoint> settle(GridShape shape, TokenSnap snap, List<Piece> pieces) {
        return settle(shape, snap, pieces, List.of());
    }

    /**
     * Where the pieces go, as {@link #settle(GridShape, TokenSnap, List)} has it, with those the players know of
     * ({@code known}) placed first, among themselves only, and the {@code hidden} ones then around all of them: where a
     * PC or an NPC the players see lands tells them nothing of an NPC hidden from them.
     */
    public static Map<UUID, BoardPoint> settle(GridShape shape, TokenSnap snap, List<Piece> known,
                                               List<Piece> hidden) {
        Map<UUID, BoardPoint> moved = new LinkedHashMap<>();
        if (snap == TokenSnap.FREE) {
            return moved;
        }
        Set<List<Integer>> taken = new HashSet<>();
        settle(shape, snap, known, taken, moved);
        settle(shape, snap, hidden, taken, moved);
        return moved;
    }

    /** Places the pieces, in {@link #ORDER}, around what is {@code taken}, adding where each one that moves goes. */
    private static void settle(GridShape shape, TokenSnap snap, List<Piece> pieces, Set<List<Integer>> taken,
                               Map<UUID, BoardPoint> moved) {
        for (Piece piece : pieces.stream().sorted(ORDER).toList()) {
            BoardPoint spot = place(shape, snap, piece, taken);
            taken.addAll(cells(shape, spot, piece.size()));
            if (spot.x() != piece.x() || spot.y() != piece.y()) {
                moved.put(piece.id(), spot);
            }
        }
    }

    /** Where a piece goes: where it would land, else the free place nearest it, else where it would land after all. */
    private static BoardPoint place(GridShape shape, TokenSnap snap, Piece piece, Set<List<Integer>> taken) {
        BoardPoint landing = snap.snap(shape, piece.x(), piece.y(), piece.size());
        if (free(cells(shape, landing, piece.size()), taken)) {
            return landing;
        }
        BoardPoint from = new BoardPoint(piece.x(), piece.y());
        List<BoardPoint> places = places(shape, snap, landing, piece.size());
        places.sort(Comparator.comparingDouble((BoardPoint p) -> p.distanceTo(from))
                .thenComparingDouble(BoardPoint::y).thenComparingDouble(BoardPoint::x));
        for (BoardPoint place : places) {
            if (free(cells(shape, place, piece.size()), taken)) {
                // Snapped again, so it is exactly where a token put down there lands.
                return snap.snap(shape, place.x(), place.y(), piece.size());
            }
        }
        return landing;
    }

    private static boolean free(Set<List<Integer>> cells, Set<List<Integer>> taken) {
        return cells.stream().noneMatch(taken::contains);
    }

    /** The places a piece of {@code size} may go within {@link #RINGS} rings of {@code landing}. */
    private static @NonNull List<BoardPoint> places(GridShape shape, TokenSnap snap, BoardPoint landing, double size) {
        Set<BoardPoint> places = new HashSet<>();
        if (shape.hexes()) {
            boolean corners = TokenSize.across(size) % 2 == 0;
            for (Hexes.Hex hex : Hexes.within(Hexes.at(shape, landing.x(), landing.y()), RINGS)) {
                if (corners) {
                    Hexes.corners(shape, hex).forEach(c -> places.add(rounded(c)));
                } else {
                    places.add(Hexes.center(shape, hex));
                }
            }
            return new ArrayList<>(places);
        }
        double step = snap == TokenSnap.HALF ? SQUARE / 2.0 : SQUARE;
        int rings = snap == TokenSnap.HALF ? 2 * RINGS : RINGS;
        for (int i = -rings; i <= rings; i++) {
            for (int j = -rings; j <= rings; j++) {
                places.add(new BoardPoint(landing.x() + i * step, landing.y() + j * step));
            }
        }
        return new ArrayList<>(places);
    }

    /** A corner, rounded so the same corner of neighboring hexes is one place. */
    private static @NonNull BoardPoint rounded(BoardPoint point) {
        return new BoardPoint(Math.round(point.x() * 1000) / 1000.0, Math.round(point.y() * 1000) / 1000.0);
    }

    /** The squares or hexes a piece of {@code size} centered at {@code spot} takes, as cells that compare equal. */
    static Set<List<Integer>> cells(GridShape shape, BoardPoint spot, double size) {
        Set<List<Integer>> cells = new HashSet<>();
        if (shape.hexes()) {
            Hexes.footprint(shape, spot.x(), spot.y(), size).forEach(h -> cells.add(List.of(h.q(), h.r())));
            return cells;
        }
        int across = TokenSize.across(size);
        int left = (int) Math.floor((spot.x() - across * SQUARE / 2.0) / SQUARE + 0.5);
        int top = (int) Math.floor((spot.y() - across * SQUARE / 2.0) / SQUARE + 0.5);
        for (int i = 0; i < across; i++) {
            for (int j = 0; j < across; j++) {
                cells.add(List.of(left + i, top + j));
            }
        }
        return cells;
    }
}
