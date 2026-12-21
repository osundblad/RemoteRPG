package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;

import java.util.Set;
import java.util.function.BiPredicate;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * How many squares across a PC or NPC token is: ½, 1 (the default), 2, 3 or 4. Its footprint is {@link #across} squares
 * each way, its center in the footprint's middle: what snapping, the fog's view of it and measuring go by. A ½ token
 * still takes its one square. It sees and shines {@link #extraReach} further than a token of size 1, from its center,
 * so that a range counts from its edge.
 */
public final class TokenSize {

    /** The size of a token that was given none. */
    public static final double DEFAULT = 1;

    private static final Set<Double> SIZES = Set.of(0.5, 1.0, 2.0, 3.0, 4.0);

    private TokenSize() {
    }

    /** Whether a token may have this size. */
    public static boolean valid(double size) {
        return SIZES.contains(size);
    }

    /** How many squares across its footprint is: a ½ token takes one square. */
    public static int across(double size) {
        return (int) Math.max(1, size);
    }

    /** How much further than a token of size 1 one of this size sees and shines, in squares: none for ½ and 1. */
    public static double extraReach(double size) {
        return Math.max(0, (size - 1) / 2);
    }

    /**
     * Whether {@code test} holds for the center of any square of the footprint of a token of this size centered at
     * ({@code x}, {@code y}); for a token of one square, its own center.
     */
    public static boolean anySquareCenter(double x, double y, double size, BiPredicate<Double, Double> test) {
        int across = across(size);
        double first = -(across - 1) / 2.0 * SQUARE;
        for (int i = 0; i < across; i++) {
            for (int j = 0; j < across; j++) {
                if (test.test(x + first + i * SQUARE, y + first + j * SQUARE)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Whether {@code test} holds for the middle of any square or hex of the footprint of a token of this size centered
     * at ({@code x}, {@code y}) on a grid of {@code shape}: on hexes the middles of the hexes it would take where it
     * would land ({@link Hexes#footprint}), moved along with it when it is not on them.
     */
    public static boolean anyCellCenter(GridShape shape, double x, double y, double size,
                                        BiPredicate<Double, Double> test) {
        if (!shape.hexes()) {
            return anySquareCenter(x, y, size, test);
        }
        BoardPoint spot = Hexes.spot(shape, x, y, size);
        for (Hexes.Hex hex : Hexes.footprint(shape, x, y, size)) {
            BoardPoint middle = Hexes.center(shape, hex);
            if (test.test(x + middle.x() - spot.x(), y + middle.y() - spot.y())) {
                return true;
            }
        }
        return false;
    }

    /**
     * Where a token's center goes when it changes size on a grid of {@code shape}: on squares its footprint's top left
     * stays ({@link #resized(double, double, double)}); on hexes, whose footprints grow all round, its center stays.
     */
    public static @NonNull BoardPoint resized(GridShape shape, double x, double y, double from, double to) {
        if (shape.hexes()) {
            return new BoardPoint(x, y);
        }
        return new BoardPoint(resized(x, from, to), resized(y, from, to));
    }

    /**
     * Where a token's center goes on one axis (x or y) when it changes size: its footprint's top left stays where it is,
     * so it grows to the right and down, and shrinking back puts it back where it was.
     */
    public static double resized(double center, double from, double to) {
        return center + (across(to) - across(from)) * SQUARE / 2.0;
    }
}
