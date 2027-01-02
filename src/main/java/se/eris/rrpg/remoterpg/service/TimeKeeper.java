package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.LightOutDto;
import se.eris.rrpg.remoterpg.dto.TimeMove;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/**
 * A campaign's in-game time (see {@link GameTime}): the GM keeps it and moves it on, and the rounds of fights, the turns
 * outside them and the rests move it on by themselves, by the lengths the GM gave them. The lights tokens carry burn
 * down with it: each move puts out those whose time has come, on any of the campaign's maps. A move the GM made, or a
 * rest's, can be taken back for {@link #KEEP}, in memory (lost at a restart): the time goes back by as much, and the
 * lights the move put out are lit again, those still as it left them.
 *
 * <p>Rounds and turns on a map hidden from the players wait until it is shown, while the players see the time: a time
 * that moved would tell them of a fight they know nothing of ({@link GameTime#waiting}, {@link #shown}).
 */
@Service
@Transactional
public class TimeKeeper {

    /** How long a move can be taken back. */
    static final Duration KEEP = Duration.ofMinutes(30);
    /** How many moves of a campaign can be taken back, the latest. */
    static final int KEPT = 20;
    /** The latest time there is: the end of Day 100 000. */
    static final long MAX_NOW = 100_000 * GameTime.DAY - 1;
    /** The longest round, in seconds. */
    static final int MAX_ROUND_SECONDS = 600;
    /** The longest turn outside fights, and the longest rest, in minutes: a day, and 30 days. */
    static final int MAX_TURN_MINUTES = 24 * 60;
    static final int MAX_REST_MINUTES = 30 * 24 * 60;
    /** How many rests may have a length. */
    static final int MAX_RESTS = 20;
    /** When the time starts if the GM says nothing: Day 1 at 08:00. */
    static final long DEFAULT_START = 8 * GameTime.HOUR;

    private final GameSessionRepository sessions;
    private final TokenRepository tokens;
    private final TokenCache tokenCache;
    private final FogService fog;
    private final Clock clock;
    private final ConcurrentMap<UUID, Deque<Move>> moves = new ConcurrentHashMap<>();
    /** How often a campaign's waiting time was dropped; changed while the campaign's turn is held. */
    private final ConcurrentMap<UUID, Integer> dropped = new ConcurrentHashMap<>();

    @Autowired
    public TimeKeeper(GameSessionRepository sessions, TokenRepository tokens, TokenCache tokenCache, FogService fog) {
        this(sessions, tokens, tokenCache, fog, Clock.systemUTC());
    }

    TimeKeeper(GameSessionRepository sessions, TokenRepository tokens, TokenCache tokenCache, FogService fog,
               Clock clock) {
        this.sessions = sessions;
        this.tokens = tokens;
        this.tokenCache = tokenCache;
        this.fog = fog;
        this.clock = clock;
    }

    /**
     * What moving the time did: from when to when, in seconds from Day 1 at 00:00, the id that takes it back (null when
     * it cannot be), whether it is hidden from the players, and the events: the campaign's settings with the new time,
     * and the lights that went out.
     */
    public record Moved(UUID id, long from, long to, boolean hidden, List<BoardEvent> events) {

        /** Its line in the Dice log: "Time: Day 3 · 22:00 → Day 4 · 06:00", and why in brackets (null: no why). */
        public String line(@Nullable String why) {
            String line = "Time: " + GameTime.text(from) + " → " + GameTime.text(to);
            return why == null ? line : line + " (" + why + ")";
        }
    }

    /** A move that can be taken back: when it was made, by how much, and the lights it put out, with their outAt. */
    private record Move(UUID id, Instant at, long seconds, Map<UUID, Long> putOut) {
    }

    /**
     * Saves how the campaign keeps its in-game time (GM): whether it does, whether the players see it, and the lengths
     * of a round, a turn and each rest. What the time is now is not changed by this; only when it is kept the first time
     * it starts at {@code settings.now()} (Day 1 at 08:00 when null). A time no longer kept drops what waited for hidden
     * maps to be shown: as rounds and turns move nothing while the time is not kept, it never passes, also when the time
     * is kept again before such a map is shown.
     *
     * @return the settings changed event
     * @throws org.springframework.web.server.ResponseStatusException 400 for a length out of bounds
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, GameTime settings) {
        Authorization.requireGm(actor, sessionId);
        if (settings == null) {
            throw Errors.badRequest("Time settings are required");
        }
        GameSession session = sessions.require(sessionId);
        Long now = session.getTime().now();
        if (now == null && settings.kept()) {
            now = settings.now() == null ? DEFAULT_START : settings.now();
        }
        Map<UUID, Long> waiting = settings.kept() ? session.getTime().waiting() : Map.of();
        session.setTime(checked(settings.withNow(now).withWaiting(waiting)));
        if (!settings.kept()) {
            dropped.merge(sessionId, 1, Integer::sum);
        }
        return BoardEvent.settingsChanged(BoardSettings.settingsOf(session));
    }

    /**
     * The campaign's tokens whose lights burn down, to be sent again once the players may see the time: until then
     * they had them without when they go out. None while the players may not see it.
     */
    @Transactional(readOnly = true)
    public List<BoardEvent> burningLights(UUID sessionId) {
        if (!sessions.require(sessionId).getTime().playersSee()) {
            return List.of();
        }
        return tokens.findBySessionId(sessionId).stream().map(Token::getMapId).distinct()
                .flatMap(mapId -> tokenCache.onMap(sessionId, mapId).stream()
                        .filter(t -> t.light() != null && t.light().burnsFor() != null)
                        .map(t -> BoardEvent.tokenUpdated(mapId, t))).toList();
    }

    /**
     * The time after checking it (from the GM, or a campaign archive): the lengths within bounds, the rests' names
     * stripped, what it is now from Day 1 to Day 100 000.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 for anything out of bounds
     */
    static GameTime checked(GameTime time) {
        requireBetween(time.roundSeconds(), 1, MAX_ROUND_SECONDS, "A round takes from 1 to %d seconds");
        if (time.turnMinutes() != null) {
            requireBetween(time.turnMinutes(), 1, MAX_TURN_MINUTES, "A turn takes from 1 to %d minutes");
        }
        if (time.restMinutes().size() > MAX_RESTS) {
            throw Errors.badRequest("At most " + MAX_RESTS + " rests can have a length");
        }
        Map<String, Integer> rests = new LinkedHashMap<>();
        time.restMinutes().forEach((rest, minutes) -> {
            if (rest.isBlank()) {
                throw Errors.badRequest("A rest's length needs the rest's name");
            }
            if (rest.strip().length() > SheetResources.MAX_REST_NAME) {
                throw Errors.badRequest("Rest names can be at most " + SheetResources.MAX_REST_NAME + " characters");
            }
            requireBetween(minutes, 1, MAX_REST_MINUTES, "A rest takes from 1 to %d minutes");
            rests.put(rest.strip(), minutes);
        });
        if (time.now() != null) {
            requireTime(time.now());
        }
        return time.withRestMinutes(rests);
    }

    /**
     * Moves the in-game time (GM): on or back by some seconds, or to a time. It can be taken back, with the lights it
     * put out (see {@link #undo}).
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 for a move to before Day 1 or after Day 100 000,
     *                                                                or neither or both of seconds and a time; 409 while
     *                                                                the campaign does not keep its time
     */
    public @Nullable Moved move(ParticipantPrincipal actor, UUID sessionId, TimeMove move) {
        Authorization.requireGm(actor, sessionId);
        if (move == null || (move.seconds() == null) == (move.to() == null)) {
            throw Errors.badRequest("Say how much to move the time, or to when");
        }
        GameTime time = sessions.require(sessionId).getTime();
        if (!time.running()) {
            throw Errors.conflict("The campaign does not keep in-game time");
        }
        long to = move.to() != null ? move.to() : time.now() + move.seconds();
        requireTime(to);
        return pass(sessionId, to - time.now(), true);
    }

    /**
     * Takes back a move of the time (GM): the time goes back by as much, and the lights it put out that are still out
     * as it left them are lit again.
     *
     * @return the events
     * @throws org.springframework.web.server.ResponseStatusException 404 when the move can no longer be taken back
     */
    public List<BoardEvent> undo(ParticipantPrincipal actor, UUID sessionId, UUID id) {
        Authorization.requireGm(actor, sessionId);
        List<BoardEvent> events = takeBack(sessionId, id);
        if (events == null) {
            throw Errors.notFound("Too late to take it back");
        }
        return events;
    }

    /**
     * The time a number of rounds of the fight on the map take passes (back when {@code rounds} is negative, as Previous
     * takes a round back), or waits until the map is shown: the events, none while the campaign does not keep its time.
     */
    List<BoardEvent> roundsPassed(GameMap map, int rounds) {
        return passedOn(map, (long) rounds * sessions.require(map.getSessionId()).getTime().roundSeconds());
    }

    /**
     * The time a turn outside fights takes passes, or waits until the map is shown: the events, none when turns do not
     * move the time.
     */
    List<BoardEvent> turnPassed(GameMap map) {
        return passedOn(map, sessions.require(map.getSessionId()).getTime().turnSeconds());
    }

    /** Whether the campaign keeps its in-game time. */
    boolean keeps(UUID sessionId) {
        return sessions.require(sessionId).getTime().running();
    }

    /** Whether the players see the in-game time. */
    boolean playersSee(UUID sessionId) {
        return sessions.require(sessionId).getTime().playersSee();
    }

    /** How often the campaign's waiting time was dropped: what waited at another count than now never passes. */
    int timesDropped(UUID sessionId) {
        return dropped.getOrDefault(sessionId, 0);
    }

    /** Whether time that passes on the map waits until it is shown: the players see the time, and not the map. */
    boolean waits(GameMap map) {
        GameTime time = sessions.require(map.getSessionId()).getTime();
        return !map.isRevealed() && time.running() && time.playersSee();
    }

    /** Some seconds pass on the map: now, or, for a time the players see on a map they do not, once it is shown. */
    List<BoardEvent> passedOn(GameMap map, long seconds) {
        GameSession session = sessions.require(map.getSessionId());
        GameTime time = session.getTime();
        if (waits(map)) {
            session.setTime(time.withWaiting(map.getId(), time.waiting().getOrDefault(map.getId(), 0L) + seconds));
            return List.of();
        }
        return events(pass(session.getId(), seconds, false));
    }

    /** The map is shown to the players: the time that waited for it passes. The events, none when none waited. */
    List<BoardEvent> shown(GameMap map) {
        long seconds = forgetMap(map);
        return events(pass(map.getSessionId(), seconds, false));
    }

    /** No time waits for the map to be shown any more, as it is, or is deleted: the seconds that did. */
    long forgetMap(GameMap map) {
        GameSession session = sessions.require(map.getSessionId());
        Long seconds = session.getTime().waiting().get(map.getId());
        if (seconds == null) {
            return 0;
        }
        session.setTime(session.getTime().withWaiting(map.getId(), 0));
        return seconds;
    }

    private static List<BoardEvent> events(@Nullable Moved moved) {
        return moved == null ? List.of() : moved.events();
    }

    /** How long the rest of that name takes while the campaign keeps its time, in seconds; else 0. */
    long restSeconds(UUID sessionId, String rest) {
        GameTime time = sessions.require(sessionId).getTime();
        return time.running() ? time.restSeconds(rest) : 0;
    }

    /**
     * Moves the time by some seconds, putting out the lights whose time comes; {@code undoable} keeps the move to be
     * taken back. Null while the campaign does not keep its time, or for no move at all.
     */
    @Nullable Moved pass(UUID sessionId, long seconds, boolean undoable) {
        GameSession session = sessions.require(sessionId);
        GameTime time = session.getTime();
        if (!time.running() || seconds == 0) {
            return null;
        }
        long from = time.now();
        long to = Math.clamp(from + seconds, 0, MAX_NOW);
        session.setTime(time.withNow(to));
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.timeMoved(BoardSettings.settingsOf(session)));
        Map<UUID, Long> putOut = to > from ? putOut(sessionId, to, events) : Map.of();
        UUID id = null;
        if (undoable) {
            id = UUID.randomUUID();
            keep(sessionId, new Move(id, clock.instant(), to - from, putOut));
        }
        return new Moved(id, from, to, !time.playersSee(), events);
    }

    /**
     * Takes back a move kept to be taken back, without asking who asks (a rest's own undo has asked): the events, or
     * null when the move is not kept (any more).
     */
    @Nullable List<BoardEvent> takeBack(UUID sessionId, UUID id) {
        Move move = take(sessionId, id);
        if (move == null) {
            return null;
        }
        GameSession session = sessions.require(sessionId);
        GameTime time = session.getTime();
        if (time.now() == null) {
            return List.of();
        }
        long to = Math.clamp(time.now() - move.seconds(), 0, MAX_NOW);
        session.setTime(time.withNow(to));
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.timeMoved(BoardSettings.settingsOf(session)));
        Set<UUID> changedMaps = new LinkedHashSet<>();
        move.putOut().forEach((tokenId, outAt) -> tokens.findById(tokenId)
                .filter(t -> sessionId.equals(t.getSessionId()))
                .ifPresent(token -> {
                    Light light = token.getLight();
                    if (light != null && light.burntOut() && outAt > to) {
                        token.setLight(light.withLit(true).withOutAt(outAt).withLeft(null));
                        events.add(BoardEvent.tokenUpdated(token.getMapId(), tokenCache.dto(tokens.save(token))));
                        changedMaps.add(token.getMapId());
                    }
                }));
        changedMaps.forEach(fog::autoRecalculate);
        return events;
    }

    /** Puts out the lights of the campaign's tokens whose time came by {@code now}: theirs before, by token. */
    private Map<UUID, Long> putOut(UUID sessionId, long now, List<BoardEvent> events) {
        Map<UUID, Long> putOut = new LinkedHashMap<>();
        List<LightOutDto> out = new ArrayList<>();
        Set<UUID> changedMaps = new LinkedHashSet<>();
        for (Token token : tokens.findBySessionId(sessionId)) {
            Light light = token.getLight();
            if (light != null && light.lit() && light.outAt() != null && light.outAt() <= now) {
                putOut.put(token.getId(), light.outAt());
                token.setLight(light.withLit(false).withOutAt(null).withLeft(0L));
                events.add(BoardEvent.tokenUpdated(token.getMapId(), tokenCache.dto(tokens.save(token))));
                out.add(LightOutDto.of(token));
                changedMaps.add(token.getMapId());
            }
        }
        changedMaps.forEach(fog::autoRecalculate);
        if (!out.isEmpty()) {
            events.add(BoardEvent.lightsOut(out));
        }
        return putOut;
    }

    /**
     * A token's light as it is to be after a change: {@code sent} (checked), burning down from what {@code before} had
     * left. Only the GM says how long it burns for; another keeps what it was. Lit, it goes out at {@code now} plus
     * what it has left (a new one when it had nothing left, or burns for a new length); not lit, it keeps what it has
     * left. While the time is not kept ({@code now} null) a light that is lit does not burn down.
     */
    static @Nullable Light burning(@Nullable Light before, @Nullable Light sent, boolean gm, @Nullable Long now) {
        if (sent == null) {
            return null;
        }
        Long burnsFor = gm ? sent.burnsFor() : before == null ? null : before.burnsFor();
        if (burnsFor == null) {
            return sent.withBurnsFor(null).withOutAt(null).withLeft(null);
        }
        boolean sameLength = before != null && burnsFor.equals(before.burnsFor());
        Long left = sameLength ? before.leftAt(now) : null;
        if (sent.lit()) {
            if (sameLength && before.lit()) {
                return sent.withBurnsFor(burnsFor).withOutAt(before.outAt()).withLeft(null);
            }
            long burns = left == null || left <= 0 ? burnsFor : left;
            return now == null ? sent.withBurnsFor(burnsFor).withOutAt(null).withLeft(null)
                    : sent.withBurnsFor(burnsFor).withOutAt(now + burns).withLeft(null);
        }
        return sent.withBurnsFor(burnsFor).withOutAt(null).withLeft(left);
    }

    /**
     * Gives the character's tokens on its other maps that carry a light the same burning light as {@code token}, so a
     * torch follows its bearer from map to map: lit or not, and its time. The events of those that changed.
     */
    List<BoardEvent> carryOver(UUID sessionId, Token token) {
        Light light = token.getLight();
        if (light == null || token.getCharacterId() == null) {
            return List.of();
        }
        List<BoardEvent> events = new ArrayList<>();
        Set<UUID> changedMaps = new LinkedHashSet<>();
        for (Token other : tokens.findByCharacterId(sessionId, token.getCharacterId())) {
            Light theirs = other.getLight();
            if (other.getId().equals(token.getId()) || theirs == null) {
                continue;
            }
            Light carried = theirs.withLit(light.lit()).withBurnsFor(light.burnsFor()).withOutAt(light.outAt())
                    .withLeft(light.left());
            if (!carried.equals(theirs)) {
                other.setLight(carried);
                events.add(BoardEvent.tokenUpdated(other.getMapId(), tokenCache.dto(tokens.save(other))));
                changedMaps.add(other.getMapId());
            }
        }
        changedMaps.forEach(fog::autoRecalculate);
        return events;
    }

    private static void requireBetween(int value, int min, int max, String message) {
        if (value < min || value > max) {
            throw Errors.badRequest(message.formatted(max));
        }
    }

    private static void requireTime(long seconds) {
        if (seconds < 0 || seconds > MAX_NOW) {
            throw Errors.badRequest("The time is from Day 1 at 00:00 to Day " + (MAX_NOW / GameTime.DAY + 1));
        }
    }

    private void keep(UUID sessionId, Move move) {
        Deque<Move> kept = moves.computeIfAbsent(sessionId, _ -> new ArrayDeque<>());
        synchronized (kept) {
            kept.addLast(move);
            while (kept.size() > KEPT) {
                kept.removeFirst();
            }
        }
    }

    /** The move with this id, no longer kept; null when there is none, or it is too old. */
    private @Nullable Move take(UUID sessionId, @Nullable UUID id) {
        Deque<Move> kept = moves.get(sessionId);
        if (kept == null || id == null) {
            return null;
        }
        synchronized (kept) {
            Instant oldest = clock.instant().minus(KEEP);
            kept.removeIf(m -> m.at().isBefore(oldest));
            Move move = kept.stream().filter(m -> m.id().equals(id)).findFirst().orElse(null);
            if (move != null) {
                kept.remove(move);
            }
            return move;
        }
    }

    /** Forgets the moves of a deleted campaign. */
    public void forget(UUID sessionId) {
        moves.remove(sessionId);
        dropped.remove(sessionId);
    }
}
