package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ClockFilledDto;
import se.eris.rrpg.remoterpg.dto.FillClockRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.CommandThrottles;
import java.util.UUID;

/**
 * Filling the campaign's clocks (made, changed and deleted over the board's socket). The change of a clock the players
 * see goes in the Dice log once saved, on the caller's line of the last few seconds about it when there is one, and
 * the caller gets the line back for their Undo.
 */
@RestController
@RequestMapping("/api")
public class ClockController {

    private final BoardEventPublisher publisher;
    private final ClockCommands clocks;
    private final DiceRolls dice;
    private final CommandThrottles throttles;

    public ClockController(BoardEventPublisher publisher, ClockCommands clocks, DiceRolls dice,
                           CommandThrottles throttles) {
        this.publisher = publisher;
        this.clocks = clocks;
        this.dice = dice;
        this.throttles = throttles;
    }

    /**
     * Sets how many of a clock's segments are filled, or adds to it: the GM any clock, a player a shown one the GM lets
     * the players fill. {@code undo} names the caller's line this takes back, which is struck through.
     */
    @PutMapping("/sessions/{sessionId}/clocks/{clockId}/filled")
    public @NonNull ClockFilledDto fill(@PathVariable UUID sessionId, @PathVariable UUID clockId,
                                        @RequestBody FillClockRequest request, ParticipantPrincipal actor) {
        throttles.logged(actor.participantId());
        ClockCommands.Filled filled = clocks.fill(actor, sessionId, clockId, request);
        publisher.publish(sessionId, filled.event());
        if (request.undo() != null) {
            dice.undo(sessionId, actor.participantId(), request.undo())
                    .ifPresent(line -> publisher.publishRoll(sessionId, BoardEvent.rolled(line)));
            return new ClockFilledDto(filled.clock(), null, null);
        }
        ClockCommands.Line line = filled.line();
        if (line == null) {
            return new ClockFilledDto(filled.clock(), null, null);
        }
        DiceRolls.NoteLine note = dice.note(sessionId, new DiceRolls.Noted(actor.participantId(), null, false),
                line.key(), line.from(), line.to(), filled::text);
        publisher.publishRoll(sessionId, BoardEvent.rolled(note.roll()));
        return new ClockFilledDto(filled.clock(), note.roll().id(), note.from());
    }
}
