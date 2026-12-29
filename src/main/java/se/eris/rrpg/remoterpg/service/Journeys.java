package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.TravelParty;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.JourneyDto;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.ConcurrentMap;

/**
 * The parties' journeys over the travel maps. The server holds the route, and the GM's board asks for one hex of it
 * after another, so that the GM can halt the party on the way and nobody is sent what lies beyond. The in-game time
 * moves on once, as the journey is over ({@link TimeKeeper}), by what the party was not behind it ({@link TravelParties}). One journey is under way on a map at most: one whose GM
 * went away in the middle is over as the next begins, or as the party is found somewhere else.
 *
 * <p>A journey can be taken back for {@link #KEEP}: the party goes back to where it began, the hexes it explored are
 * hidden again and the time goes back by as much. Kept in memory only (see "One instance" in CLAUDE.md).
 */
@Service
@Transactional
public class Journeys {

    /** How long a journey can be taken back. */
    static final Duration KEEP = Duration.ofMinutes(30);
    /** How long one that is never ended is kept: its time passes as the next begins, so that may be the day after. */
    static final Duration KEEP_UNFINISHED = Duration.ofDays(2);
    /** How many journeys of a campaign can be taken back, the latest. */
    static final int KEPT = 20;

    private final TravelMaps travelMaps;
    private final BoardAccess access;
    private final TravelParties parties;
    private final TimeKeeper time;
    private final Clock clock;
    /**
     * The campaigns' journeys, the latest last. They are changed only while the campaign's turn is held, but for {@link
     * #sweep}, which lets go of old ones at any time.
     */
    private final ConcurrentMap<UUID, Deque<Journey>> journeys = new ConcurrentHashMap<>();

    @Autowired
    public Journeys(TravelMaps travelMaps, TravelParties parties, BoardAccess access, TimeKeeper time) {
        this(travelMaps, parties, access, time, Clock.systemUTC());
    }

    Journeys(TravelMaps travelMaps, TravelParties parties, BoardAccess access, TimeKeeper time, Clock clock) {
        this.parties = parties;
        this.travelMaps = travelMaps;
        this.access = access;
        this.time = time;
        this.clock = clock;
    }

    /**
     * What became of a journey: how it stands, the events, and the lines for the Dice log, one for each journey that is
     * over with it (this one, or one before it that was never ended).
     */
    public record Step(JourneyDto journey, List<BoardEvent> events, List<Line> lines) {
    }

    /** A line for the Dice log with its id, hidden from the players while they may not see the in-game time. */
    public record Line(UUID id, String text, boolean hidden) {
    }

    /** A journey, and how far it has come. */
    private static final class Journey {
        private final UUID id = UUID.randomUUID();
        private final UUID mapId;
        private final UUID partyId;
        /** What the party was called as it set out: it may be off the map before the journey is over. */
        private final String name;
        private final TravelMaps.Route route;
        private final List<Integer> explored = new ArrayList<>();
        private int hexes;
        private int minutes;
        /** When it was over; null while it goes on. */
        private volatile @Nullable Instant over;
        private final Instant begun;
        /** The move of the in-game time to take back with it, and when the time was then; null for none. */
        private @Nullable UUID timeId;
        private @Nullable Long to;
        /** How long the in-game time waits to pass until the map is shown, in seconds; 0 when it passed. */
        private long waits;
        /** {@link TimeKeeper#timesDropped} as it began to wait. */
        private int dropped;

        /** How the time passed for the parties; null while it goes on, or when no time is kept. */
        private TravelParties.@Nullable Spent spent;

        private Journey(UUID mapId, TravelParty party, TravelMaps.Route route, Instant begun) {
            this.partyId = party.id();
            this.name = party.name();
            this.begun = begun;
            this.mapId = mapId;
            this.route = route;
        }

        /** The hex the party has come to. */
        private int at() {
            return hexes == 0 ? route.from() : route.hexes().get(hexes - 1);
        }

        private JourneyDto dto() {
            return new JourneyDto(id, hexes, route.hexes().size(), minutes, over != null, to);
        }
    }

    /**
     * The party sets out (GM): it goes to the first hex of the route.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 for a route that cannot be gone; 409 on a map
     *                                                                hidden from the players, where no time passes
     */
    public @NonNull Step start(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TravelCommand wanted) {
        GameMap map = travelMaps.travelable(actor, sessionId, mapId);
        TravelMaps.Route route = travelMaps.route(map, wanted); // refuses a party that is not there
        Journey journey = new Journey(mapId, travelMaps.party(map, wanted.partyId()), route, clock.instant());
        List<BoardEvent> events = new ArrayList<>();
        List<Line> lines = new ArrayList<>();
        kept(sessionId).stream().filter(j -> j.mapId.equals(mapId) && j.over == null)
                .forEach(left -> end(map, left, events, lines));
        keep(sessionId, journey);
        go(map, journey, events, lines);
        return new Step(journey.dto(), events, lines);
    }

    /**
     * The party goes on to the next hex (GM); at the last one the journey is over. It is over too, where it had come,
     * when the party was put somewhere else in the meantime or the map was hidden.
     *
     * @throws org.springframework.web.server.ResponseStatusException 404 when no such journey is under way
     */
    public @NonNull Step on(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID id) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        Journey journey = underWay(sessionId, mapId, id);
        List<BoardEvent> events = new ArrayList<>();
        List<Line> lines = new ArrayList<>();
        if (map.isRevealed() && isWhereItCame(map, journey)) {
            go(map, journey, events, lines);
        } else {
            end(map, journey, events, lines);
        }
        return new Step(journey.dto(), events, lines);
    }

    /** The party halts where it is (GM), and the journey is over. */
    public @NonNull Step halt(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID id) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        Journey journey = underWay(sessionId, mapId, id);
        List<BoardEvent> events = new ArrayList<>();
        List<Line> lines = new ArrayList<>();
        end(map, journey, events, lines);
        return new Step(journey.dto(), events, lines);
    }

    /**
     * Takes back a journey that is over (GM).
     *
     * @return the events
     * @throws org.springframework.web.server.ResponseStatusException 404 when it can no longer be taken back; 409 when
     *                                                                the party has moved on since, or another traveled
     */
    public @NonNull List<BoardEvent> undo(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID id) {
        GameMap map = access.gmTravelMap(actor, sessionId, mapId);
        Instant oldest = clock.instant().minus(KEEP);
        Deque<Journey> kept = kept(sessionId);
        Journey journey = kept.stream().filter(j -> j.id.equals(id) && j.mapId.equals(mapId) && j.over != null
                && !j.over.isBefore(oldest)).findFirst()
                .orElseThrow(() -> Errors.notFound("Too late to take the journey back"));
        if (!isWhereItCame(map, journey)) {
            throw Errors.conflict("The party has moved on since: take that back first");
        }
        // Its time counts on this one's. One not over yet has taken none, and may have been
        // left so for good; one of a party deleted since cannot be taken back first.
        if (kept.stream().dropWhile(j -> j != journey).anyMatch(later -> later.over != null
                && later.mapId.equals(mapId) && !later.partyId.equals(journey.partyId)
                && travelMaps.party(map, later.partyId) != null)) {
            throw Errors.conflict("Another party has traveled since: take that back first");
        }
        kept.remove(journey);
        List<BoardEvent> events = new ArrayList<>();
        events.add(travelMaps.goBack(map, journey.partyId, journey.route.from(), journey.explored));
        if (journey.spent != null) {
            events.addAll(parties.takeBack(journey.spent));
        }
        if (journey.waits != 0 && journey.dropped == time.timesDropped(sessionId)) {
            // It waits no longer, or, when the map was shown meanwhile and it passed, it goes back.
            events.addAll(time.passedOn(map, -journey.waits));
        }
        List<BoardEvent> timeBack = journey.timeId == null ? null : time.takeBack(sessionId, journey.timeId);
        if (timeBack != null) {
            events.addAll(timeBack);
        }
        return events;
    }

    /** Forgets the journeys of a deleted campaign, or one put in the trash. */
    public void forget(UUID sessionId) {
        journeys.remove(sessionId);
    }

    private boolean isWhereItCame(GameMap map, Journey journey) {
        TravelParty party = travelMaps.party(map, journey.partyId);
        return party != null && Objects.equals(party.hex(), journey.at());
    }

    /** The party goes one hex further, and the journey is over when that was the last. */
    private void go(GameMap map, Journey journey, List<BoardEvent> events, List<Line> lines) {
        int next = journey.route.hexes().get(journey.hexes);
        BoardEvent event = travelMaps.goTo(map, journey.partyId, next);
        journey.minutes += journey.route.minutes().get(journey.hexes);
        journey.hexes++;
        if (event.travelChange().explored() != null) {
            journey.explored.addAll(event.travelChange().explored());
        }
        events.add(event);
        if (journey.hexes == journey.route.hexes().size()) {
            end(map, journey, events, lines);
        }
    }

    /** The journey is over: the time it took passes, and the Dice log tells of it. */
    private void end(GameMap map, Journey journey, List<BoardEvent> events, List<Line> lines) {
        journey.over = clock.instant();
        // Hidden meanwhile, the map is the GM's again, and so is what the party on it is called now.
        boolean hidden = !map.isRevealed();
        TravelParty party = travelMaps.party(map, journey.partyId);
        String traveled = (party == null ? journey.name : party.name()) + " traveled "
                + (journey.hexes == 1 ? "1 hex" : journey.hexes + " hexes");
        long seconds = journey.minutes * 60L;
        if (time.keeps(map.getSessionId())) {
            journey.spent = parties.spend(map, journey.partyId, seconds);
            events.addAll(journey.spent.events());
            seconds = journey.spent.passed();
        }
        if (seconds == 0 && journey.minutes != 0) {
            lines.add(new Line(journey.id, traveled + ", " + duration(journey.minutes) + " (catching up with the time)",
                    hidden || !time.playersSee(map.getSessionId())));
            return;
        }
        if (time.waits(map)) {
            events.addAll(time.passedOn(map, seconds));
            journey.waits = seconds;
            journey.dropped = time.timesDropped(map.getSessionId());
            lines.add(new Line(journey.id, traveled + ", " + duration(journey.minutes)
                    + " (the time passes once the map is shown)", true));
            return;
        }
        TimeKeeper.Moved moved = time.pass(map.getSessionId(), seconds, true);
        if (moved == null) {
            lines.add(new Line(journey.id, traveled + ", " + duration(journey.minutes), hidden));
            return;
        }
        journey.timeId = moved.id();
        journey.to = moved.to();
        events.addAll(moved.events());
        lines.add(new Line(journey.id, moved.line(traveled), hidden || moved.hidden()));
    }

    /** A while as "2 h 30 min". */
    private static String duration(int minutes) {
        int hours = minutes / 60;
        int rest = minutes % 60;
        return hours == 0 ? rest + " min" : rest == 0 ? hours + " h" : hours + " h " + rest + " min";
    }

    private Journey underWay(UUID sessionId, UUID mapId, UUID id) {
        return kept(sessionId).stream().filter(j -> j.id.equals(id) && j.mapId.equals(mapId) && j.over == null)
                .findFirst().orElseThrow(() -> Errors.notFound("The journey is over"));
    }

    /** The campaign's journeys; an empty one that keeps nothing when it has none. */
    private Deque<Journey> kept(UUID sessionId) {
        return journeys.getOrDefault(sessionId, new ConcurrentLinkedDeque<>());
    }

    private void keep(UUID sessionId, Journey journey) {
        Instant now = clock.instant();
        journeys.compute(sessionId, (_, before) -> {
            Deque<Journey> kept = before == null ? new ConcurrentLinkedDeque<>() : before;
            kept.removeIf(old -> isTooOld(old, now));
            kept.addLast(journey);
            while (kept.size() > KEPT) {
                kept.removeFirst();
            }
            return kept;
        });
    }

    private static boolean isTooOld(Journey journey, Instant now) {
        Instant over = journey.over;
        return over == null ? journey.begun.isBefore(now.minus(KEEP_UNFINISHED)) : over.isBefore(now.minus(KEEP));
    }

    /** Lets go of the journeys too old to take back or to end, also of campaigns nobody plays any more. */
    @Scheduled(fixedRate = 60_000)
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void sweep() {
        Instant now = clock.instant();
        journeys.keySet().forEach(sessionId -> journeys.computeIfPresent(sessionId, (_, kept) -> {
            kept.removeIf(old -> isTooOld(old, now));
            return kept.isEmpty() ? null : kept;
        }));
    }
}
