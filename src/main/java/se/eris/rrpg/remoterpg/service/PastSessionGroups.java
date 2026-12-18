package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * How a campaign's rolls and fights fall into past sessions: first into the planned sessions, each of which takes what
 * happened from {@link #AROUND} before it starts to {@link #AROUND} after it ends (two that close in on each other
 * share the time between them half each); what is left over is split where nothing happened for more than
 * {@link #GAP}. Pure: what happened, and the planned sessions, are given.
 */
final class PastSessionGroups {

    /** How long before a planned session starts, and after it ends, what happens still belongs to it. */
    static final Duration AROUND = Duration.ofHours(2);
    /** The quiet time that parts two sessions that were not planned. */
    static final Duration GAP = Duration.ofHours(4);

    private PastSessionGroups() {
    }

    /** A planned session: when it starts and ends, and its note (null for none). */
    record Planned(Instant start, Instant end, String note) {
    }

    /** Something that happened: a roll, or the start of a fight. */
    record Happened(Instant at, boolean fight) {
    }

    /**
     * A past session: what happened from {@code from} up to {@code to} belongs to it. {@code start} is what it is
     * dated by, a planned session's start or else the first thing that happened; {@code planned} is the planned
     * session it is, null for none. {@code happened} is what happened in it, the earliest first.
     */
    record Group(Instant from, Instant to, Instant start, Planned planned, List<Happened> happened) {

        long rolls() {
            return happened.stream().filter(h -> !h.fight()).count();
        }

        long fights() {
            return happened.stream().filter(Happened::fight).count();
        }
    }

    /** The past sessions, the latest first: every planned one, and what happened outside them. */
    static List<Group> group(List<Planned> plannedSessions, List<Happened> happenings) {
        List<Planned> planned = plannedSessions.stream().sorted(Comparator.comparing(Planned::start)).toList();
        List<Happened> happened = happenings.stream().sorted(Comparator.comparing(Happened::at)).toList();
        List<Instant[]> windows = windows(planned);
        List<List<Happened>> inPlanned = new ArrayList<>();
        planned.forEach(_ -> inPlanned.add(new ArrayList<>()));
        List<Happened> left = new ArrayList<>();
        for (Happened h : happened) {
            int window = windowOf(windows, h.at());
            if (window < 0) {
                left.add(h);
            } else {
                inPlanned.get(window).add(h);
            }
        }
        List<Group> groups = new ArrayList<>();
        for (int i = 0; i < planned.size(); i++) {
            Instant[] window = windows.get(i);
            groups.add(new Group(window[0], window[1], planned.get(i).start(), planned.get(i), inPlanned.get(i)));
        }
        List<Happened> run = new ArrayList<>();
        for (Happened h : left) {
            if (!run.isEmpty() && Duration.between(run.getLast().at(), h.at()).compareTo(GAP) > 0) {
                groups.add(unplanned(run));
                run = new ArrayList<>();
            }
            run.add(h);
        }
        if (!run.isEmpty()) {
            groups.add(unplanned(run));
        }
        groups.sort(Comparator.comparing(Group::start).reversed());
        return groups;
    }

    /**
     * Each planned session's time, from {@link #AROUND} before its start up to {@link #AROUND} after its end; where two
     * would overlap, they meet halfway between the first's end and the second's start (at the second's start when the
     * sessions themselves overlap).
     */
    private static List<Instant[]> windows(List<Planned> planned) {
        List<Instant[]> windows = new ArrayList<>();
        for (Planned p : planned) {
            windows.add(new Instant[]{p.start().minus(AROUND), p.end().plus(AROUND)});
        }
        for (int i = 0; i + 1 < windows.size(); i++) {
            Instant[] first = windows.get(i);
            Instant[] second = windows.get(i + 1);
            if (first[1].isAfter(second[0])) {
                Instant end = planned.get(i).end();
                Instant start = planned.get(i + 1).start();
                Instant meet = start.isAfter(end) ? end.plus(Duration.between(end, start).dividedBy(2)) : start;
                first[1] = meet;
                second[0] = meet;
            }
        }
        return windows;
    }

    /** The index of the window {@code at} falls in, or -1 for none. */
    private static int windowOf(List<Instant[]> windows, Instant at) {
        for (int i = 0; i < windows.size(); i++) {
            Instant[] window = windows.get(i);
            if (!at.isBefore(window[0]) && at.isBefore(window[1])) {
                return i;
            }
        }
        return -1;
    }

    /** A session that was not planned: what happened in it, up to a microsecond after the last of it. */
    private static @NonNull Group unplanned(List<Happened> run) {
        Instant first = run.getFirst().at();
        return new Group(first, run.getLast().at().plusNanos(1000), first, null, List.copyOf(run));
    }
}
