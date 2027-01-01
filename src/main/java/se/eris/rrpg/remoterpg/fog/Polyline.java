package se.eris.rrpg.remoterpg.fog;

import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.List;

/**
 * A line of one or more straight lines, each starting where the one before it ends: a wall, straight or bent. Places
 * along it are fractions of its whole length, 0 at its start and 1 at its end.
 */
public record Polyline(List<Segment> lines) {

    public Polyline {
        if (lines.isEmpty()) {
            throw new IllegalArgumentException("A line needs two points");
        }
        lines = List.copyOf(lines);
    }

    public Polyline(Segment line) {
        this(List.of(line));
    }

    /** The line from ({@code x1}, {@code y1}) by the points of {@code bends} (x, y, x, y, ...) to the other end. */
    public static @NonNull Polyline of(double x1, double y1, double[] bends, double x2, double y2) {
        List<Segment> lines = new ArrayList<>(bends.length / 2 + 1);
        double x = x1;
        double y = y1;
        for (int i = 0; i + 1 < bends.length; i += 2) {
            lines.add(new Segment(x, y, bends[i], bends[i + 1]));
            x = bends[i];
            y = bends[i + 1];
        }
        lines.add(new Segment(x, y, x2, y2));
        return new Polyline(lines);
    }

    /** How long it is, along all its lines. */
    public double length() {
        return lines.stream().mapToDouble(Segment::length).sum();
    }

    /** The points between its ends, x, y, x, y, ...; none for a straight one. */
    public double @NonNull [] bends() {
        double[] bends = new double[2 * (lines.size() - 1)];
        for (int i = 1; i < lines.size(); i++) {
            bends[2 * i - 2] = lines.get(i).x1();
            bends[2 * i - 1] = lines.get(i).y1();
        }
        return bends;
    }

    /** The piece of it from {@code from} to {@code to} along it, {@code from} the smaller. */
    public @NonNull Polyline between(double from, double to) {
        if (lines.size() == 1) {
            return new Polyline(lines.getFirst().between(from, to));
        }
        double length = length();
        double start = from * length;
        double end = to * length;
        List<Segment> piece = new ArrayList<>();
        double at = 0;
        for (Segment line : lines) {
            double own = line.length();
            double a = Math.max(0, start - at);
            double b = Math.min(own, end - at);
            if (a < b) {
                // A line that is in the piece whole stays as it is, to the last bit
                piece.add(a == 0 && b == own ? line : line.between(a / own, b / own));
            }
            at += own;
        }
        return piece.isEmpty() ? new Polyline(lines.getFirst().between(0, 0)) : new Polyline(piece);
    }
}
