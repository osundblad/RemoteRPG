package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

/**
 * Cuts drawings where the eraser went over them, for erasing only the parts it touched. The frontend's
 * {@code cutPolyline} mirrors this to show the cuts before they are made.
 */
final class StrokePieces {

    /** Shorter pieces (in board pixels) are erased too. */
    static final double MIN_LENGTH = 1;

    /** A stretch shorter than this (in board pixels) is not cut out: the eraser only grazed the line. */
    private static final double MIN_CUT = 0.01;

    private StrokePieces() {
    }

    /**
     * What is left of a line outside everything within {@code reach} of the path, as lines of their own (none: all of
     * it goes), or null when the path does not touch it. Line and path are flat lists x0, y0, x1, y1, ...; a line of
     * a single point is a dot, which goes whole. No piece has more points than the line.
     */
    static List<double[]> outside(double[] points, double[] path, double reach) {
        if (points.length < 2 || !Box.of(points, 0, points.length).near(Box.of(path, 0, path.length), reach)) {
            return null;
        }
        List<double[]> bands = bandsNear(points, path, reach);
        if (bands.isEmpty()) {
            return null;
        }
        if (length(points) == 0) {
            Segment dot = new Segment(points[0], points[1], points[0], points[1]);
            return bands.stream().anyMatch(band -> insideBand(dot, band, reach) != null) ? List.of() : null;
        }
        List<double[]> pieces = new ArrayList<>();
        Points piece = new Points(points.length);
        boolean touched = false;
        for (int i = 0; i + 3 < points.length; i += 2) {
            Segment segment = new Segment(points[i], points[i + 1], points[i + 2], points[i + 3]);
            List<double[]> cuts = cuts(segment, bands, reach);
            touched |= !cuts.isEmpty();
            double at = 0;
            for (double[] cut : cuts) {
                if (cut[0] > at) {
                    piece.startAt(segment, at);
                    piece.add(segment.pointAt(cut[0]));
                }
                piece.endInto(pieces);
                at = Math.max(at, cut[1]);
            }
            if (at < 1) {
                piece.startAt(segment, at);
                piece.add(new double[]{segment.x2(), segment.y2()});
            }
        }
        piece.endInto(pieces);
        return touched ? pieces : null;
    }

    /** The stretches of the segment within reach of the bands, as fractions along it, in order. */
    private static List<double[]> cuts(Segment s, List<double[]> bands, double reach) {
        double length = Math.hypot(s.x2() - s.x1(), s.y2() - s.y1());
        double minX = Math.min(s.x1(), s.x2()) - reach;
        double maxX = Math.max(s.x1(), s.x2()) + reach;
        double minY = Math.min(s.y1(), s.y2()) - reach;
        double maxY = Math.max(s.y1(), s.y2()) + reach;
        List<double[]> cuts = new ArrayList<>();
        for (double[] band : bands) {
            if (Math.max(band[0], band[2]) < minX || Math.min(band[0], band[2]) > maxX
                    || Math.max(band[1], band[3]) < minY || Math.min(band[1], band[3]) > maxY) {
                continue;
            }
            double[] cut = insideBand(s, band, reach);
            if (cut != null && (cut[1] - cut[0]) * length >= MIN_CUT) {
                cuts.add(cut);
            }
        }
        cuts.sort(Comparator.comparingDouble(cut -> cut[0]));
        return cuts;
    }

    /** The steps of the path that come near the line at all, as x1, y1, x2, y2; a path of one point is one step. */
    private static List<double[]> bandsNear(double[] points, double[] path, double reach) {
        Box line = Box.of(points, 0, points.length);
        if (path.length == 2) {
            return List.of(new double[]{path[0], path[1], path[0], path[1]});
        }
        List<double[]> bands = new ArrayList<>();
        for (int i = 0; i + 3 < path.length; i += 2) {
            if (line.near(Box.of(path, i, i + 4), reach)) {
                bands.add(Arrays.copyOfRange(path, i, i + 4));
            }
        }
        return bands;
    }

    /**
     * The stretch of the segment within reach of a step of the path, or null. All that is within reach of the step (a
     * circle around each end, and the rectangle between) is convex, so the segment is in it over a single stretch.
     */
    private static double[] insideBand(Segment s, double[] band, double reach) {
        double[] start = s.insideCircle(band[0], band[1], reach);
        if (band[0] == band[2] && band[1] == band[3]) {
            return start;
        }
        return union(union(start, s.insideCircle(band[2], band[3], reach)), insideRectangle(s, band, reach));
    }

    private static double[] union(double[] a, double[] b) {
        if (a == null || b == null) {
            return a == null ? b : a;
        }
        return new double[]{Math.min(a[0], b[0]), Math.max(a[1], b[1])};
    }

    /** The stretch of the segment beside the step, at most reach from it on either side (Liang-Barsky), or null. */
    private static double[] insideRectangle(Segment s, double[] band, double reach) {
        double length = Math.hypot(band[2] - band[0], band[3] - band[1]);
        double ux = (band[2] - band[0]) / length;
        double uy = (band[3] - band[1]) / length;
        // The segment's start and direction, along the step and across it
        double along = (s.x1() - band[0]) * ux + (s.y1() - band[1]) * uy;
        double across = (s.y1() - band[1]) * ux - (s.x1() - band[0]) * uy;
        double dAlong = (s.x2() - s.x1()) * ux + (s.y2() - s.y1()) * uy;
        double dAcross = (s.y2() - s.y1()) * ux - (s.x2() - s.x1()) * uy;
        double[] p = {-dAlong, dAlong, -dAcross, dAcross};
        double[] q = {along, length - along, across + reach, reach - across};
        double from = 0;
        double to = 1;
        for (int i = 0; i < 4; i++) {
            if (p[i] == 0) {
                if (q[i] < 0) {
                    return null;
                }
            } else if (p[i] < 0) {
                from = Math.max(from, q[i] / p[i]);
            } else {
                to = Math.min(to, q[i] / p[i]);
            }
        }
        return from > to ? null : new double[]{from, to};
    }

    private static double length(double[] points) {
        double length = 0;
        for (int i = 0; i + 3 < points.length; i += 2) {
            length += Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
        }
        return length;
    }

    /** A piece being gathered: the points of it so far. */
    private static final class Points {
        private final double[] values;
        private int size;

        Points(int capacity) {
            values = new double[capacity];
        }

        /** The piece starts at {@code t} along the segment, unless it goes on from the segment before. */
        void startAt(Segment segment, double t) {
            if (size == 0) {
                add(segment.pointAt(t));
            }
        }

        void add(double[] point) {
            values[size++] = point[0];
            values[size++] = point[1];
        }

        /** The piece ends here: added to the pieces unless it is too short to keep. */
        void endInto(List<double[]> pieces) {
            double[] piece = Arrays.copyOf(values, size);
            size = 0;
            if (length(piece) >= MIN_LENGTH) {
                pieces.add(piece);
            }
        }
    }

    /** The box around some points. */
    private record Box(double minX, double minY, double maxX, double maxY) {

        static Box of(double[] points, int from, int to) {
            double minX = Double.POSITIVE_INFINITY;
            double minY = Double.POSITIVE_INFINITY;
            double maxX = Double.NEGATIVE_INFINITY;
            double maxY = Double.NEGATIVE_INFINITY;
            for (int i = from; i + 1 < to; i += 2) {
                minX = Math.min(minX, points[i]);
                maxX = Math.max(maxX, points[i]);
                minY = Math.min(minY, points[i + 1]);
                maxY = Math.max(maxY, points[i + 1]);
            }
            return new Box(minX, minY, maxX, maxY);
        }

        boolean near(Box other, double reach) {
            return other.minX <= maxX + reach && other.maxX >= minX - reach
                    && other.minY <= maxY + reach && other.maxY >= minY - reach;
        }
    }
}
