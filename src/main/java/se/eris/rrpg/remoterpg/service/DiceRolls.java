package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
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
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.BiFunction;
import java.util.function.IntUnaryOperator;

/**
 * Dice rolled at the table, rolled here so nobody can fake a result. Every roll is kept in the database for a year
 * (see {@link DiceRollLogRepository}; not those made in the player view, which only the GMs saw), written with the
 * campaign's next save, where the past sessions are read from; each campaign's last {@value #MAX_LOG} are in memory
 * too, read back from the database after a restart. Rolls are not part of archives.
 */
@Service
public class DiceRolls {

    static final int MAX_LOG = 200;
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
    private final ConcurrentMap<UUID, Deque<RollDto>> logs = new ConcurrentHashMap<>();
    /** By campaign, the line of its log that another change can go on (see {@link #note}). */
    private final ConcurrentMap<UUID, Joinable> joinable = new ConcurrentHashMap<>();
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;

    public DiceRolls(ParticipantRepository participants, GameMapRepository maps, TokenCache tokenCache,
                     DiceRollLogRepository kept, Users users) {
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
     *                                                                PCs to roll for, 403 when a player rolls for all
     *                                                                PCs
     */
    public RollDto roll(ParticipantPrincipal actor, UUID sessionId, RollCommand cmd) {
        Authorization.requireMember(actor, sessionId);
        if (DisplayNames.holdsEmoji(cmd.notation())) {
            // A part named in quotes shows under the roller's name, beside the shield an admin's has
            throw Errors.badRequest("What you roll can't have emoji");
        }
        DiceNotation dice;
        try {
            dice = DiceNotation.parse(cmd.notation());
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest(e.getMessage());
        }
        String name = participants.findById(actor.participantId()).map(Participant::getDisplayName).orElse("?");
        List<DiceNotation.RolledRoll> results = List.of();
        List<RollDto.PcRoll> pcs = List.of();
        try {
            if (cmd.rollsForPcs()) {
                pcs = pcsOn(actor, sessionId, cmd.mapId()).stream()
                        .map(token -> new RollDto.PcRoll(token.id(), token.label(), dice.roll(random).rolls()))
                        .toList();
            } else {
                results = dice.roll(random).rolls();
            }
        } catch (IllegalArgumentException e) {
            // A formula the dice made impossible, such as a division by a die minus one that came up 1.
            throw Errors.badRequest(e.getMessage());
        }
        String label = cmd.label() == null || cmd.label().isBlank() ? null : cmd.label().strip();
        if (label != null && label.length() > MAX_LABEL) {
            throw Errors.badRequest("A roll's label can be at most " + MAX_LABEL + " characters");
        }
        // A roll in the player view tries out the players' dice: only game masters see it.
        boolean preview = cmd.inPreview() && actor.isGm();
        RollDto roll = stamped(new RollDto(cmd.id() == null ? UUID.randomUUID() : cmd.id(), actor.participantId(),
                name, cmd.notation().strip(), results, cmd.hidden() || preview, Instant.now(), pcs, preview, label));
        Deque<RollDto> log = logOf(sessionId);
        synchronized (log) {
            if (cmd.id() != null && log.stream().anyMatch(r -> r.id().equals(cmd.id()))) {
                throw Errors.badRequest("There is already a roll with that id");
            }
            add(log, roll);
        }
        kept.insert(sessionId, roll);
        return roll;
    }

    /**
     * Adds a roll the server made to the campaign's log, such as the initiative a fight rolled: once the command that
     * rolled it is saved, so the log never has a roll of a change that did not happen. Gives the roll as the log has
     * it, {@linkplain #stamped stamped} with whether its maker is an admin, to send to the players.
     */
    public @NonNull RollDto log(UUID sessionId, RollDto roll) {
        RollDto logged = stamped(roll);
        Deque<RollDto> log = logOf(sessionId);
        synchronized (log) {
            add(log, logged);
        }
        kept.insert(sessionId, logged);
        return logged;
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
        Deque<RollDto> log = logOf(sessionId);
        RollDto shown = null;
        synchronized (log) {
            List<RollDto> rolls = new ArrayList<>(log);
            for (int i = 0; i < rolls.size(); i++) {
                RollDto roll = rolls.get(i);
                if (roll.id().equals(id) && roll.hidden() && !roll.preview()) {
                    shown = new RollDto(roll.id(), roll.participantId(), roll.name(), roll.notation(),
                            roll.results(), false, roll.at(), roll.pcs(), false, roll.label(), roll.tokenId(),
                            roll.note(), roll.undone(), roll.admin());
                    rolls.set(i, shown);
                    log.clear();
                    log.addAll(rolls);
                    break;
                }
            }
        }
        if (shown == null) {
            throw Errors.notFound("Roll not found");
        }
        kept.update(sessionId, shown);
        return shown;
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
        Deque<RollDto> log = logOf(sessionId);
        RollDto line;
        int start = from;
        boolean joined = false;
        synchronized (log) {
            Joinable last = joinable.get(sessionId);
            RollDto previous = log.peekLast();
            Instant now = Instant.now();
            if (key != null && last != null && previous != null && previous.id().equals(last.id())
                    && !previous.undone() && last.key().equals(key)
                    && previous.participantId().equals(noted.participantId())
                    && Duration.between(last.at(), now).compareTo(NOTE_JOIN) < 0) {
                start = last.from();
                // The line is written again, with whether its person is an admin now: they may have been unmade since
                line = withNote(previous, text.apply(start, to), false, admin);
                log.removeLast();
                log.addLast(line);
                joinable.put(sessionId, new Joinable(line.id(), key, last.from(), now));
                joined = true;
            } else {
                line = new RollDto(noted.id() == null ? UUID.randomUUID() : noted.id(), noted.participantId(), name,
                        "", List.of(), noted.hidden(), now, namedWithoutEmoji(noted.pcs()), false, null,
                        noted.tokenId(), text.apply(from, to), false, admin);
                add(log, line);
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
        Deque<RollDto> log = logOf(sessionId);
        RollDto undone = null;
        synchronized (log) {
            List<RollDto> lines = new ArrayList<>(log);
            for (int i = 0; i < lines.size(); i++) {
                RollDto line = lines.get(i);
                if (line.id().equals(id) && line.note() != null && !line.undone()
                        && line.participantId().equals(participantId)) {
                    undone = withNote(line, line.note(), true);
                    lines.set(i, undone);
                    log.clear();
                    log.addAll(lines);
                    break;
                }
            }
            Joinable last = joinable.get(sessionId);
            if (last != null && last.id().equals(id)) {
                joinable.remove(sessionId);
            }
        }
        if (undone == null) {
            return Optional.empty();
        }
        kept.update(sessionId, undone);
        return Optional.of(undone);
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

    /** The campaign's log in memory: read from the database the first time it is needed (after a restart). */
    private Deque<RollDto> logOf(UUID sessionId) {
        return logs.computeIfAbsent(sessionId, id -> new ArrayDeque<>(kept.latest(id, MAX_LOG)));
    }

    private static void add(Deque<RollDto> log, RollDto roll) {
        log.addLast(roll);
        while (log.size() > MAX_LOG) {
            log.removeFirst();
        }
    }

    /** The PC tokens on a map of the campaign, sorted by name; only the GM rolls for them all. */
    private List<TokenDto> pcsOn(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Authorization.requireGm(actor);
        if (mapId == null || maps.findByIdAndSessionId(mapId, sessionId).isEmpty()) {
            throw Errors.badRequest("Choose a map to roll for its PCs");
        }
        List<TokenDto> pcs = tokenCache.onMap(sessionId, mapId).stream()
                .filter(token -> token.type() == TokenType.PC)
                .sorted(Comparator.comparing(TokenDto::label, String.CASE_INSENSITIVE_ORDER))
                .toList();
        if (pcs.isEmpty()) {
            throw Errors.badRequest("There are no PCs on this map to roll for");
        }
        return pcs;
    }

    /**
     * The campaign's recent rolls the viewer may see, oldest first. With {@code asPlayers} the GM sees only what the
     * players all see.
     */
    public @NonNull List<RollDto> visibleTo(ParticipantPrincipal viewer, UUID sessionId, boolean asPlayers) {
        Deque<RollDto> log = logOf(sessionId);
        synchronized (log) {
            return log.stream().filter(roll -> visible(roll, viewer, asPlayers)).toList();
        }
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
