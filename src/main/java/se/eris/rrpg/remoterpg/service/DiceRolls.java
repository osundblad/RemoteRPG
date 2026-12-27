package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.DiceRollLogRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.BiFunction;
import java.util.function.Function;
import java.util.function.IntUnaryOperator;

/**
 * Dice rolled at the table, rolled here so nobody can fake a result. Every roll is kept in the database for a year
 * (see {@link DiceRollLogRepository}; not those made in the player view, which only the GMs saw), written with the
 * campaign's next save, where the past sessions are read from; each campaign's last {@value #MAX_LOG} are in memory too
 * (fewer when they are very large), read back from the database after a restart, or when the campaigns' logs took too
 * much memory together and this one had not been used for the longest time. Rolls are not part of archives.
 */
@Service
public class DiceRolls {

    static final int MAX_LOG = 200;
    /** About how many bytes of memory a campaign's log may take ({@link RollSize}); the oldest lines go first. */
    static final long MAX_LOG_BYTES = 2_000_000;
    /** About how many bytes all campaigns' logs may take, before those used longest ago are forgotten. */
    static final long MAX_ALL_BYTES = 64_000_000;
    /**
     * The most dice and numbers in one line. A roll for all PCs that comes to more is refused; another line, such as a
     * fight's initiative, has only the totals of what does not fit ({@link RollSize#shortened}).
     */
    static final int MAX_IN_LINE = 2_000;
    /** The longest label a roll may have. */
    static final int MAX_LABEL = 80;
    /** What a roll from a sheet is named after when its token's name is nothing but emoji. */
    static final String UNNAMED_TOKEN = "Token";

    /** What a line that is no roll says when it said nothing but emoji, so that it does not show as a roll. */
    static final String UNNAMED_NOTE = "(no name)";
    /** How soon a participant's next change of the same thing goes on the line of the last (see {@link #note}). */
    static final Duration NOTE_JOIN = Duration.ofSeconds(10);

    private final ParticipantRepository participants;
    private final GameMapRepository maps;
    private final DiceRollLogRepository kept;
    private final Users users;
    private final IntUnaryOperator random;
    private final ConcurrentMap<UUID, Log> logs = new ConcurrentHashMap<>();
    /** By campaign, the line of its log that another change can go on (see {@link #note}). */
    private final ConcurrentMap<UUID, Joinable> joinable = new ConcurrentHashMap<>();
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final PartyNames names;
    /** Counts the uses of the logs, to tell which was used last. */
    private final AtomicLong uses = new AtomicLong();
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public DiceRolls(ParticipantRepository participants, GameMapRepository maps, TokenCache tokenCache,
                     DiceRollLogRepository kept, Users users, Limits limits, PartyNames names) {
        this.names = names;
        this.limits = limits;
        this.tokenCache = tokenCache;
        this.users = users;
        this.participants = participants;
        this.maps = maps;
        this.kept = kept;
        SecureRandom secure = new SecureRandom();
        this.random = sides -> secure.nextInt(sides) + 1;
    }

    /**
     * Rolls for a participant and adds the roll to the campaign's log. A roll for all PCs (GM only) rolls the dice once
     * for each PC token on the given map.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 when the dice cannot be read or there are no
     *                                                                PCs to roll for, or too much is rolled for them,
     *                                                                403 when a player rolls for all PCs
     */
    public RollDto roll(ParticipantPrincipal actor, UUID sessionId, RollCommand cmd) {
        Authorization.requireMember(actor, sessionId);
        if (DisplayNames.holdsEmoji(cmd.notation())) {
            // A part named in quotes shows under the roller's name, beside the shield an admin's has
            throw refused("What you roll can't have emoji");
        }
        long most = limits.of(Limit.DICE_LENGTH);
        if (cmd.notation() != null && cmd.notation().length() > most) {
            throw new RollRefusedException(new LimitReachedException(HttpStatus.BAD_REQUEST,
                    "Dice must be at most " + most + " characters"));
        }
        DiceNotation dice;
        try {
            dice = DiceNotation.parse(cmd.notation());
        } catch (IllegalArgumentException e) {
            throw refused(e.getMessage());
        }
        String name = participants.findById(actor.participantId()).map(Participant::getDisplayName).orElse("?");
        List<DiceNotation.RolledRoll> results = List.of();
        List<RollDto.PcRoll> pcs = List.of();
        try {
            if (cmd.rollsForPcs()) {
                pcs = rolledFor(pcsOn(actor, sessionId, cmd.mapId()), dice);
            } else {
                results = dice.roll(random).rolls();
            }
        } catch (IllegalArgumentException e) {
            // A formula the dice made impossible, such as a division by a die minus one that came up 1.
            throw refused(e.getMessage());
        }
        String label = cmd.label() == null || cmd.label().isBlank() ? null : cmd.label().strip();
        if (label != null && label.length() > MAX_LABEL) {
            throw Errors.badRequest("A roll's label can be at most " + MAX_LABEL + " characters");
        }
        // A roll in the player view tries out the players' dice: only game masters see it.
        boolean preview = cmd.inPreview() && actor.isGm();
        RollDto roll = stamped(RollSize.shortened(new RollDto(cmd.id() == null ? UUID.randomUUID() : cmd.id(),
                actor.participantId(), name, cmd.notation().strip(), results, cmd.hidden() || preview, Instant.now(),
                pcs, preview, label), MAX_IN_LINE));
        return writing(sessionId, log -> {
            synchronized (log) {
                if (cmd.id() != null && log.lines.stream().anyMatch(r -> r.id().equals(cmd.id()))) {
                    throw Errors.badRequest("There is already a roll with that id");
                }
                log.add(roll);
            }
            kept.insert(sessionId, roll);
            return roll;
        });
    }

    private static RollRefusedException refused(String message) {
        return new RollRefusedException(HttpStatus.BAD_REQUEST, message);
    }

    /**
     * The dice rolled once for each of the PCs; refused when they come to more than {@link #MAX_IN_LINE} dice and
     * numbers in all.
     */
    private List<RollDto.PcRoll> rolledFor(List<RollDto.PcRoll> pcs, DiceNotation dice) {
        List<RollDto.PcRoll> rolled = new ArrayList<>(pcs.size());
        int count = 0;
        for (RollDto.PcRoll pc : pcs) {
            List<DiceNotation.RolledRoll> results = dice.roll(random).rolls();
            count += RollSize.count(results);
            if (count > MAX_IN_LINE) {
                throw refused(String.format(Locale.US,
                        "That is too many dice for %d PCs: roll at most %,d for all of them together", pcs.size(),
                        MAX_IN_LINE));
            }
            rolled.add(new RollDto.PcRoll(pc.tokenId(), pc.name(), results));
        }
        return List.copyOf(rolled);
    }

    /**
     * Adds a roll the server made to the campaign's log, such as the initiative a fight rolled: once the command that
     * rolled it is saved, so the log never has a roll of a change that did not happen. Gives the roll as the log has
     * it, {@linkplain #stamped stamped} with whether its maker is an admin, to send to the players.
     */
    public @NonNull RollDto log(UUID sessionId, RollDto roll) {
        RollDto logged = stamped(RollSize.shortened(roll, MAX_IN_LINE));
        return writing(sessionId, log -> {
            synchronized (log) {
                log.add(logged);
            }
            kept.insert(sessionId, logged);
            return logged;
        });
    }

    /**
     * The line with whether the person it is named after is an admin of the server now (see {@link RollDto#admin}),
     * kept with it from then on: false for a roll from a sheet, named after its token. What shows beside the shield
     * there holds no emoji, as a name does not ({@link DisplayNames#withoutEmoji}): the roll's label, what was rolled
     * (whose parts can be named in quotes, as anything), what came of it (the parts' names, a formula's text, the
     * level of a test), the PCs' rolls and names (a roll for every PC, a fight's rolls), and the token's name on a roll
     * from a sheet, so that none passes for it.
     */
    private RollDto stamped(RollDto line) {
        String label = line.label() == null ? "" : DisplayNames.withoutEmoji(line.label());
        String name = line.namedAfterItsMaker() ? line.name() : DisplayNames.withoutEmoji(line.name());
        String notation = line.notation() == null ? null : DisplayNames.withoutEmoji(line.notation());
        List<RollDto.PcRoll> pcs = line.pcs() == null ? null : line.pcs().stream()
                .map(pc -> new RollDto.PcRoll(pc.tokenId(), tokenName(pc.name()), withoutEmoji(pc.results())))
                .toList();
        return line.stamped(name.isEmpty() ? UNNAMED_TOKEN : name, notation, withoutEmoji(line.results()), pcs,
                label.isEmpty() ? null : label, line.namedAfterItsMaker() && isAdmin(line.participantId()));
    }

    /**
     * What came of the rolls, without emoji in what it says; a formula's text or a test's level of nothing but emoji is
     * none, so that the total shows in its place.
     */
    private static @Nullable List<DiceNotation.RolledRoll> withoutEmoji(
            @Nullable List<DiceNotation.RolledRoll> rolls) {
        return rolls == null ? null : rolls.stream().map(roll -> new DiceNotation.RolledRoll(roll.parts().stream()
                .map(part -> new DiceNotation.RolledPart(withoutEmoji(part.label()), part.terms(), part.total(),
                        part.compared(), part.formula()))
                .toList(), roll.total(), roll.success(), orNone(withoutEmoji(roll.text())),
                orNone(withoutEmoji(roll.level()))))
                .toList();
    }

    /** A token's name on a line of its own, without emoji; {@link #UNNAMED_TOKEN} when nothing else is left. */
    private static @NonNull String tokenName(@Nullable String name) {
        String shown = DisplayNames.withoutEmoji(name);
        return shown.isEmpty() ? UNNAMED_TOKEN : shown;
    }

    /** The PCs a line is about, their names {@linkplain #tokenName without emoji}. */
    private static @Nullable List<RollDto.PcRoll> namedWithoutEmoji(@Nullable List<RollDto.PcRoll> pcs) {
        return pcs == null ? null : pcs.stream()
                .map(pc -> new RollDto.PcRoll(pc.tokenId(), tokenName(pc.name()), pc.results())).toList();
    }

    private static @Nullable String orNone(@Nullable String text) {
        return text == null || text.isEmpty() ? null : text;
    }

    private static @Nullable String withoutEmoji(@Nullable String text) {
        return text == null ? null : DisplayNames.withoutEmoji(text, DiceRolls::suit);
    }

    /**
     * The four suits of playing cards, kept wherever they stand in what came of a roll (a part's label, a formula's
     * text, a level), whoever wrote it: a card drawn for the initiative shows one ("K\u2660"), and none of it reaches
     * the name row, where only the shield may stand.
     */
    private static boolean suit(int cp) {
        return cp == 0x2660 || cp == 0x2663 || cp == 0x2665 || cp == 0x2666;
    }

    /** Whether the participant's user (none: a guest, or the participant is gone) is an admin of the server now. */
    private boolean isAdmin(@Nullable UUID participantId) {
        return participantId != null
                && users.isAdmin(participants.findById(participantId).map(Participant::getUserId).orElse(null));
    }

    /**
     * Shows a hidden roll to everybody (GM), such as one rolled from an NPC's sheet, and gives it as it is now. A roll
     * made in the player view stays only the game masters'.
     *
     * @throws org.springframework.web.server.ResponseStatusException 403 for a player, 404 when the log has no hidden
     *                                                                roll of that id
     */
    public RollDto reveal(ParticipantPrincipal actor, UUID sessionId, UUID id) {
        Authorization.requireGm(actor, sessionId);
        if (id == null) {
            throw Errors.notFound("Roll not found");
        }
        return writing(sessionId, log -> {
            RollDto shown = shown(log, id);
            if (shown == null) {
                throw Errors.notFound("Roll not found");
            }
            kept.update(sessionId, shown);
            return shown;
        });
    }

    /** Shows the hidden roll of that id in the log to everybody; null when the log has none. */
    private static @Nullable RollDto shown(Log log, UUID id) {
        synchronized (log) {
            List<RollDto> rolls = new ArrayList<>(log.lines);
            for (int i = 0; i < rolls.size(); i++) {
                RollDto roll = rolls.get(i);
                if (roll.id().equals(id) && roll.hidden() && !roll.preview()) {
                    RollDto shown = new RollDto(roll.id(), roll.participantId(), roll.name(), roll.notation(),
                            roll.results(), false, roll.at(), roll.pcs(), false, roll.label(), roll.tokenId(),
                            roll.note(), roll.undone(), roll.admin());
                    rolls.set(i, shown);
                    log.replace(rolls);
                    return shown;
                }
            }
        }
        return null;
    }

    /**
     * Adds a line that is no roll to the campaign's log, such as a change of a resource everybody sees, once the change
     * it tells of is saved; the line as it is now. When the log's last line is one with the same {@code key} (not
     * null) that the same participant added less than {@link #NOTE_JOIN} ago, and that is not undone, the change goes
     * on that line instead: {@code text} is given how much there was before the first of them, rather than before this
     * one ({@code from}), and the line keeps its id but takes whether its person is an admin now. What the line says
     * holds no emoji (the names of tokens and clocks in it), nor do the names of the PCs it is about (a rest's), as
     * nothing beside the shield of an admin's line does ({@link #stamped}).
     *
     * @param said what the line says, from how much there was before to how much there is after
     */
    public @NonNull NoteLine note(UUID sessionId, Noted noted, @Nullable String key, int from, int to,
                                  BiFunction<Integer, Integer, String> said) {
        BiFunction<Integer, Integer, String> text = (before, after) -> {
            String shown = DisplayNames.withoutEmoji(said.apply(before, after));
            return shown.isEmpty() ? UNNAMED_NOTE : shown;
        };
        String name = participants.findById(noted.participantId()).map(Participant::getDisplayName).orElse("?");
        boolean admin = isAdmin(noted.participantId()); // read before the log is held: it may ask the database
        return writing(sessionId, log -> noted(sessionId, log, noted, key, from, to, text, name, admin));
    }

    /** {@link #note} on the campaign's log, by somebody of that name who is an admin or not. */
    private @NonNull NoteLine noted(UUID sessionId, Log log, Noted noted, @Nullable String key, int from, int to,
                                    BiFunction<Integer, Integer, String> text, String name, boolean admin) {
        RollDto line;
        int start = from;
        boolean joined = false;
        synchronized (log) {
            Joinable last = joinable.get(sessionId);
            RollDto previous = log.lines.peekLast();
            Instant now = Instant.now();
            if (last != null && previous != null && previous.id().equals(last.id())
                    && !previous.undone() && last.key().equals(key)
                    && previous.participantId().equals(noted.participantId())
                    && Duration.between(last.at(), now).compareTo(NOTE_JOIN) < 0) {
                start = last.from();
                // The line is written again, with whether its person is an admin now: they may have been unmade since
                line = withNote(previous, text.apply(start, to), false, admin);
                log.replaceLast(line);
                joinable.put(sessionId, new Joinable(line.id(), key, last.from(), now));
                joined = true;
            } else {
                line = new RollDto(noted.id() == null ? UUID.randomUUID() : noted.id(), noted.participantId(), name,
                        "", List.of(), noted.hidden(), now, namedWithoutEmoji(noted.pcs()), false, null,
                        noted.tokenId(), text.apply(from, to), false, admin);
                log.add(line);
                if (key == null) {
                    joinable.remove(sessionId);
                } else {
                    joinable.put(sessionId, new Joinable(line.id(), key, from, now));
                }
            }
        }
        if (joined) {
            kept.update(sessionId, line);
        } else {
            kept.insert(sessionId, line);
        }
        return new NoteLine(line, start);
    }

    /**
     * Who a line that is no roll is by and for (see {@link #note}): a participant, about a token (null: none) or the
     * PCs in {@code pcs}, seen by everybody unless {@code hidden}; with its {@code id}, or a new one for null.
     */
    public record Noted(UUID id, UUID participantId, UUID tokenId, boolean hidden, List<RollDto.PcRoll> pcs) {

        /** A new line by a participant about a token, seen by everybody unless {@code hidden}. */
        public Noted(UUID participantId, UUID tokenId, boolean hidden) {
            this(null, participantId, tokenId, hidden, List.of());
        }
    }

    /** A line {@link #note} added or changed, and how much there was before the first change on it. */
    public record NoteLine(RollDto roll, int from) {
    }

    /**
     * Strikes through a line that is no roll ({@link #note}), as what it tells of was taken back by the one who made
     * it; the line as it is now, or empty when the log no longer has such a line of theirs (or it is struck through).
     */
    public @NonNull Optional<RollDto> undo(UUID sessionId, UUID participantId, UUID id) {
        return writing(sessionId, log -> {
            RollDto undone = undone(sessionId, log, participantId, id);
            if (undone != null) {
                kept.update(sessionId, undone);
            }
            return Optional.ofNullable(undone);
        });
    }

    /** Strikes the participant's line of that id through in the log (see {@link #undo}); null when it has none. */
    private @Nullable RollDto undone(UUID sessionId, Log log, UUID participantId, UUID id) {
        RollDto undone = null;
        synchronized (log) {
            List<RollDto> lines = new ArrayList<>(log.lines);
            for (int i = 0; i < lines.size(); i++) {
                RollDto line = lines.get(i);
                if (line.id().equals(id) && line.note() != null && !line.undone()
                        && line.participantId().equals(participantId)) {
                    undone = withNote(line, line.note(), true);
                    lines.set(i, undone);
                    log.replace(lines);
                    break;
                }
            }
            Joinable last = joinable.get(sessionId);
            if (last != null && last.id().equals(id)) {
                joinable.remove(sessionId);
            }
        }
        return undone;
    }

    private static @NonNull RollDto withNote(RollDto line, String note, boolean undone) {
        return withNote(line, note, undone, line.admin());
    }

    /** The line saying {@code note}, struck through when {@code undone}, with whether its person is an admin. */
    private static @NonNull RollDto withNote(RollDto line, String note, boolean undone, boolean admin) {
        return new RollDto(line.id(), line.participantId(), line.name(), line.notation(), line.results(),
                line.hidden(), line.at(), line.pcs(), line.preview(), line.label(), line.tokenId(), note, undone,
                admin);
    }

    /** The log's last line, while another change can go on it (see {@link #note}): how much there was before it. */
    private record Joinable(UUID id, String key, int from, Instant at) {
    }

    /**
     * A campaign's log in memory. Whoever reads or changes its {@code lines} holds it ({@code synchronized}).
     */
    private static final class Log {

        /** Whether it is read from the database: by the first who uses it, holding it, so that only they wait. */
        private boolean read;
        /** Not when rolls that waited to be written were missing as it was read: then it is soon read again. */
        private volatile boolean whole;
        private final Deque<RollDto> lines = new ArrayDeque<>();
        /** About how many bytes the lines take. */
        private volatile long bytes;
        /** When it was used last, as {@link #uses} counts. */
        private volatile long used;
        /** How many are using it, or keeping their change in the database: it is not forgotten meanwhile. */
        private final AtomicInteger users = new AtomicInteger();

        /** Adds the line, and drops the oldest while there are too many or they take too much; never the last one. */
        private void add(RollDto line) {
            lines.addLast(line);
            long size = bytes + RollSize.bytes(line);
            while (lines.size() > MAX_LOG || size > MAX_LOG_BYTES && lines.size() > 1) {
                size -= RollSize.bytes(lines.removeFirst());
            }
            bytes = size;
        }

        /** Puts the line in the place of the last. */
        private void replaceLast(RollDto line) {
            bytes = bytes - RollSize.bytes(lines.removeLast());
            add(line);
        }

        /** The same lines, one of them changed. */
        private void replace(List<RollDto> changed) {
            lines.clear();
            lines.addAll(changed);
        }
    }

    /** Reads the campaign's log from the database when it is not yet: after a restart, or once it was forgotten. */
    private void read(UUID sessionId, Log log) {
        synchronized (log) {
            if (!log.read) {
                DiceRollLogRepository.Latest latest = kept.latest(sessionId, MAX_LOG, MAX_LOG_BYTES);
                latest.rolls().forEach(line -> log.add(RollSize.shortened(line, MAX_IN_LINE)));
                log.whole = latest.whole();
                log.read = true;
            }
        }
    }

    /**
     * Has {@code write} change the campaign's log and keep the change in the database, before anybody may read the log
     * from there again.
     */
    private <T> T writing(UUID sessionId, Function<Log, T> write) {
        return using(sessionId, true, write);
    }

    /** Has {@code work} use the campaign's log. One that is not whole stays in memory only while somebody does. */
    private <T> T using(UUID sessionId, boolean writes, Function<Log, T> work) {
        Log log = logs.compute(sessionId, (_, there) -> {
            Log its = there == null ? new Log() : there;
            its.users.incrementAndGet();
            return its;
        });
        try {
            read(sessionId, log); // not in the step above, which can hold up other campaigns
            log.used = uses.incrementAndGet();
            return work.apply(log);
        } finally {
            log.users.decrementAndGet();
            if (writes && logs.get(sessionId) != log) {
                logs.remove(sessionId); // forgotten meanwhile (see #forget), and maybe read again without the change
            } else if (!log.whole) {
                logs.computeIfPresent(sessionId,
                        (_, there) -> there == log && log.users.get() == 0 ? null : there);
            }
            forgetLeastUsed(sessionId);
        }
    }

    /**
     * Forgets the logs used longest ago while all together take more than {@link #MAX_ALL_BYTES}, but for the
     * campaign's own and those being used; first those of which nothing waits to be written, as another could be
     * read back without it (see {@link Log#whole}). They are read from the database when next needed, but for the rolls
     * made in the player view, which are not kept there.
     */
    private void forgetLeastUsed(UUID own) {
        if (allBytes() <= MAX_ALL_BYTES) {
            return;
        }
        synchronized (uses) { // one at a time, or two would forget twice as many as needed
            long all = allBytes();
            List<Used> byUse = logs.entrySet().stream()
                    .filter(entry -> !entry.getKey().equals(own))
                    .map(entry -> new Used(entry.getKey(), kept.waits(entry.getKey()), entry.getValue().used))
                    .sorted(Comparator.comparing(Used::waits).thenComparingLong(Used::at))
                    .toList();
            for (Used entry : byUse) {
                if (all <= MAX_ALL_BYTES) {
                    return;
                }
                Log log = logs.get(entry.sessionId());
                if (log != null && logs.computeIfPresent(entry.sessionId(),
                        (_, there) -> there.users.get() > 0 ? there : null) == null) {
                    joinable.remove(entry.sessionId());
                    all -= log.bytes;
                }
            }
        }
    }

    /** When a campaign's log was used last, as {@link #uses} counts, and whether some of it waits to be written. */
    private record Used(UUID sessionId, boolean waits, long at) {
    }

    private long allBytes() {
        return logs.values().stream().mapToLong(log -> log.bytes).sum();
    }

    /** The PCs on a map of the campaign, sorted by name, to roll for; only the GM rolls for them all. */
    private List<RollDto.PcRoll> pcsOn(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Authorization.requireGm(actor);
        GameMap map = mapId == null ? null : maps.findByIdAndSessionId(mapId, sessionId).orElse(null);
        if (map == null) {
            throw Errors.badRequest("Choose a map to roll for its PCs");
        }
        List<TokenDto> pcs = map.isTravel() ? tokenCache.pcsOn(map) : tokenCache.onMap(sessionId, mapId).stream()
                .filter(token -> token.type() == TokenType.PC)
                .sorted(Comparator.comparing(TokenDto::label, String.CASE_INSENSITIVE_ORDER))
                .toList();
        if (pcs.isEmpty()) {
            throw Errors.badRequest(map.isTravel() ? "No player has a PC to roll for"
                    : "There are no PCs on this map to roll for");
        }
        return names.inLog(map, pcs);
    }

    /**
     * The campaign's recent rolls the viewer may see, oldest first. With {@code asPlayers} the GM sees only what the
     * players all see.
     */
    public @NonNull List<RollDto> visibleTo(ParticipantPrincipal viewer, UUID sessionId, boolean asPlayers) {
        return using(sessionId, false, log -> {
            synchronized (log) {
                return log.lines.stream().filter(roll -> visible(roll, viewer, asPlayers)).toList();
            }
        });
    }

    /**
     * Whether a viewer may see a roll: everybody a public one, a hidden one only the GM and the roller, or the GM alone
     * (see {@link RollDto#gmsOwn}). A GM seeing
     * the board as the players do sees only the public ones, their own hidden rolls included, and the rolls made in
     * the player view, which only GMs see.
     */
    static boolean visible(RollDto roll, ParticipantPrincipal viewer, boolean asPlayers) {
        if (!roll.hidden()) {
            return true;
        }
        if (roll.preview()) {
            return viewer.isGm();
        }
        if (viewer.isGm()) {
            return !asPlayers;
        }
        return !roll.gmsOwn() && roll.participantId().equals(viewer.participantId());
    }

    /**
     * Forgets the campaign's rolls in memory: those of a deleted campaign (whose rows go with it), or after some were
     * deleted or put back in the database, from where they are read again when next needed.
     */
    public void forget(UUID sessionId) {
        logs.remove(sessionId);
        joinable.remove(sessionId);
    }
}
