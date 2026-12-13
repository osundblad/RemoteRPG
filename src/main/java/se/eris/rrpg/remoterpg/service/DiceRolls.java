package se.eris.rrpg.remoterpg.service;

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
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.IntUnaryOperator;

/**
 * Dice rolled at the table, rolled here so nobody can fake a result. Every roll is kept in the database for a year
 * (see {@link DiceRollLogRepository}; not those made in the player view, which only the GMs saw), where the past
 * sessions are read from; each campaign's last {@value #MAX_LOG} are in memory too, read back from the database after a
 * restart. Rolls are not part of archives.
 */
@Service
public class DiceRolls {

    static final int MAX_LOG = 200;
    /** The longest label a roll may have. */
    static final int MAX_LABEL = 80;

    private final ParticipantRepository participants;
    private final GameMapRepository maps;
    private final DiceRollLogRepository kept;
    private final IntUnaryOperator random;
    private final ConcurrentMap<UUID, Deque<RollDto>> logs = new ConcurrentHashMap<>();
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;

    public DiceRolls(ParticipantRepository participants, GameMapRepository maps, TokenCache tokenCache,
                     DiceRollLogRepository kept) {
        this.tokenCache = tokenCache;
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
        RollDto roll = new RollDto(cmd.id() == null ? UUID.randomUUID() : cmd.id(), actor.participantId(), name,
                cmd.notation().strip(), results, cmd.hidden() || preview, Instant.now(), pcs, preview, label);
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
     * rolled it is saved, so the log never has a roll of a change that did not happen.
     */
    public void log(UUID sessionId, RollDto roll) {
        Deque<RollDto> log = logOf(sessionId);
        synchronized (log) {
            add(log, roll);
        }
        kept.insert(sessionId, roll);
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
                            roll.results(), false, roll.at(), roll.pcs(), false, roll.label(), roll.tokenId());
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
    public List<RollDto> visibleTo(ParticipantPrincipal viewer, UUID sessionId, boolean asPlayers) {
        Deque<RollDto> log = logOf(sessionId);
        synchronized (log) {
            return log.stream().filter(roll -> visible(roll, viewer, asPlayers)).toList();
        }
    }

    /**
     * Whether a viewer may see a roll: everybody a public one, a hidden one only the GM and the roller. A GM seeing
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
        return roll.participantId().equals(viewer.participantId());
    }

    /**
     * Forgets the campaign's rolls in memory: those of a deleted campaign (whose rows go with it), or after some were
     * deleted or put back in the database, from where they are read again when next needed.
     */
    public void forget(UUID sessionId) {
        logs.remove(sessionId);
    }
}
