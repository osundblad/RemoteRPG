package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.dice.DiceNotation;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.function.IntUnaryOperator;

/**
 * Dice rolled at the table, rolled here so nobody can fake a result. Each campaign keeps its last {@value #MAX_LOG}
 * rolls in memory only: they are gone after a restart and are not part of archives.
 */
@Service
public class DiceRolls {

    static final int MAX_LOG = 200;

    private final ParticipantRepository participants;
    private final IntUnaryOperator random;
    private final ConcurrentMap<UUID, Deque<RollDto>> logs = new ConcurrentHashMap<>();

    public DiceRolls(ParticipantRepository participants) {
        this.participants = participants;
        SecureRandom secure = new SecureRandom();
        this.random = sides -> secure.nextInt(sides) + 1;
    }

    /**
     * Rolls for a participant and adds the roll to the campaign's log.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 when the dice cannot be read
     */
    public RollDto roll(ParticipantPrincipal actor, UUID sessionId, RollCommand cmd) {
        Access.requireMember(actor, sessionId);
        DiceNotation dice;
        try {
            dice = DiceNotation.parse(cmd.notation());
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest(e.getMessage());
        }
        DiceNotation.Result result = dice.roll(random);
        String name = participants.findById(actor.participantId()).map(Participant::getDisplayName).orElse("?");
        RollDto roll = new RollDto(UUID.randomUUID(), actor.participantId(), name, cmd.notation().strip(),
                result.parts(), result.total(), cmd.hidden(), Instant.now());
        Deque<RollDto> log = logs.computeIfAbsent(sessionId, _ -> new ArrayDeque<>());
        synchronized (log) {
            log.addLast(roll);
            while (log.size() > MAX_LOG) {
                log.removeFirst();
            }
        }
        return roll;
    }

    /**
     * The campaign's recent rolls the viewer may see, oldest first. With {@code asPlayers} the GM sees only what the
     * players all see.
     */
    public List<RollDto> visibleTo(ParticipantPrincipal viewer, UUID sessionId, boolean asPlayers) {
        Deque<RollDto> log = logs.get(sessionId);
        if (log == null) {
            return List.of();
        }
        synchronized (log) {
            return log.stream().filter(roll -> visible(roll, viewer, asPlayers)).toList();
        }
    }

    /**
     * Whether a viewer may see a roll: everybody a public one, a hidden one only the GM and the roller. A GM seeing
     * the board as the players do sees only the public ones, their own hidden rolls included.
     */
    static boolean visible(RollDto roll, ParticipantPrincipal viewer, boolean asPlayers) {
        if (!roll.hidden()) {
            return true;
        }
        if (viewer.isGm()) {
            return !asPlayers;
        }
        return roll.participantId().equals(viewer.participantId());
    }

    /** Forgets a deleted campaign's rolls. */
    public void forget(UUID sessionId) {
        logs.remove(sessionId);
    }
}
