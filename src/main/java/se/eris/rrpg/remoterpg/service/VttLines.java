package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.fog.Segment;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.DoubleStream;

/** Wall segments joined into the lines they make, as a Universal VTT file has its walls. */
final class VttLines {

    private record End(double x, double y) {
    }

    private VttLines() {
    }

    /**
     * Lines through all the segments, each segment in one line: a line runs on as long as exactly one other segment meets
     * its end, so it ends where walls fork, and one that comes back to its start is closed. Every line is x0, y0, x1, y1, ...
     */
    static List<double[]> joined(List<Segment> segments) {
        Map<End, List<Integer>> meeting = new LinkedHashMap<>();
        for (int i = 0; i < segments.size(); i++) {
            Segment s = segments.get(i);
            meeting.computeIfAbsent(new End(s.x1(), s.y1()), _ -> new ArrayList<>()).add(i);
            meeting.computeIfAbsent(new End(s.x2(), s.y2()), _ -> new ArrayList<>()).add(i);
        }
        Set<Integer> used = new HashSet<>();
        List<double[]> lines = new ArrayList<>();
        // From the loose ends and forks first; what is left then are closed rings.
        for (boolean rings : new boolean[]{false, true}) {
            meeting.forEach((end, here) -> {
                if (rings || here.size() != 2) {
                    for (int first : here) {
                        if (!used.contains(first)) {
                            lines.add(line(end, first, segments, meeting, used));
                        }
                    }
                }
            });
        }
        return lines;
    }

    private static double @NonNull [] line(End start, int first, List<Segment> segments,
                                           Map<End, List<Integer>> meeting, Set<Integer> used) {
        Deque<End> points = new ArrayDeque<>(List.of(start));
        Integer next = first;
        while (next != null) {
            used.add(next);
            Segment s = segments.get(next);
            End from = points.getLast();
            End a = new End(s.x1(), s.y1());
            End to = from.equals(a) ? new End(s.x2(), s.y2()) : a;
            points.add(to);
            List<Integer> here = meeting.get(to);
            next = here.size() == 2 ? here.stream().filter(i -> !used.contains(i)).findFirst().orElse(null) : null;
        }
        return points.stream().flatMapToDouble(p -> DoubleStream.of(p.x(), p.y())).toArray();
    }
}
