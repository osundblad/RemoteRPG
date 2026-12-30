package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.TimeMove;
import se.eris.rrpg.remoterpg.dto.TimeMovedDto;
import se.eris.rrpg.remoterpg.dto.TimeUndoRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.CommandThrottles;

import java.util.List;
import java.util.UUID;

/**
 * A campaign's in-game time: how the GM keeps it, the GM moving it and taking a move back (each move goes in the Dice
 * log, hidden while the players may not see the time), and lighting a new light in place of one that burnt out.
 */
@RestController
@RequestMapping("/api")
public class TimeController {

    private final BoardEventPublisher publisher;
    private final TimeKeeper time;
    private final TokenCommands tokens;
    private final DiceRolls dice;
    private final CommandThrottles throttles;

    public TimeController(BoardEventPublisher publisher, TimeKeeper time, TokenCommands tokens, DiceRolls dice,
                          CommandThrottles throttles) {
        this.publisher = publisher;
        this.time = time;
        this.tokens = tokens;
        this.dice = dice;
        this.throttles = throttles;
    }

    /** GM: saves how the campaign keeps its in-game time, and returns it as stored. */
    @PutMapping("/sessions/{sessionId}/time")
    public GameTime update(@PathVariable UUID sessionId, @RequestBody GameTime settings, ParticipantPrincipal actor) {
        throttles.logged(actor.participantId());
        BoardEvent event = time.update(actor, sessionId, settings);
        publisher.publish(sessionId, event);
        time.burningLights(sessionId).forEach(publisher.to(sessionId));
        return event.settings().time();
    }

    /** GM: moves the in-game time on, back, or to a time; a line in the Dice log tells from when to when. */
    @PostMapping("/sessions/{sessionId}/time/move")
    public @NonNull TimeMovedDto move(@PathVariable UUID sessionId, @RequestBody TimeMove move,
                                      ParticipantPrincipal actor) {
        throttles.logged(actor.participantId());
        TimeKeeper.Moved moved = time.move(actor, sessionId, move);
        moved.events().forEach(publisher.to(sessionId));
        publisher.publishRoll(sessionId, BoardEvent.rolled(dice.note(sessionId,
                new DiceRolls.Noted(moved.id(), actor.participantId(), null, moved.hidden(), List.of()), null, 0, 0,
                (_, _) -> moved.line(null)).roll()));
        return new TimeMovedDto(moved.id(), moved.from(), moved.to());
    }

    /** GM: takes back a move of the in-game time, striking its line in the Dice log through. */
    @PostMapping("/sessions/{sessionId}/time/undo")
    public void undo(@PathVariable UUID sessionId, @RequestBody TimeUndoRequest request, ParticipantPrincipal actor) {
        UUID id = request == null ? null : request.undoId();
        time.undo(actor, sessionId, id).forEach(publisher.to(sessionId));
        dice.undo(sessionId, actor.participantId(), id)
                .ifPresent(line -> publisher.publishRoll(sessionId, BoardEvent.rolled(line)));
    }

    /** Lights a new light in place of a token's burnt out one: the GM any, a player one they may move. */
    @PostMapping("/sessions/{sessionId}/tokens/{tokenId}/light/new")
    public void relight(@PathVariable UUID sessionId, @PathVariable UUID tokenId, ParticipantPrincipal actor) {
        tokens.relight(actor, sessionId, tokenId).forEach(publisher.to(sessionId));
    }
}
