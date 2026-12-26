package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.JourneyDto;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.Journeys;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.CommandThrottles;

import java.util.List;
import java.util.UUID;

/**
 * The GM's journeys with the party over a travel map (see {@link Journeys}): setting out, going on hex by hex, halting,
 * and taking a journey back. One that is over has a line in the Dice log, struck through when it is taken back.
 */
@RestController
@RequestMapping("/api/sessions/{sessionId}/maps/{mapId}/journeys")
public class JourneyController {

    private final BoardEventPublisher publisher;
    private final Journeys journeys;
    private final DiceRolls dice;
    private final CommandThrottles throttles;

    public JourneyController(BoardEventPublisher publisher, Journeys journeys, DiceRolls dice,
                             CommandThrottles throttles) {
        this.publisher = publisher;
        this.journeys = journeys;
        this.dice = dice;
        this.throttles = throttles;
    }

    /** The party sets out along a route, to its first hex. */
    @PostMapping
    public @NonNull JourneyDto start(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                     @RequestBody TravelCommand route, ParticipantPrincipal actor) {
        throttles.logged(actor.participantId());
        return publish(sessionId, actor, journeys.start(actor, sessionId, mapId, route));
    }

    /** The party goes on to the next hex. */
    @PostMapping("/{journeyId}/on")
    public @NonNull JourneyDto on(@PathVariable UUID sessionId, @PathVariable UUID mapId, @PathVariable UUID journeyId,
                                  ParticipantPrincipal actor) {
        return publish(sessionId, actor, journeys.on(actor, sessionId, mapId, journeyId));
    }

    /** The party halts where it is. */
    @PostMapping("/{journeyId}/halt")
    public @NonNull JourneyDto halt(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                    @PathVariable UUID journeyId, ParticipantPrincipal actor) {
        return publish(sessionId, actor, journeys.halt(actor, sessionId, mapId, journeyId));
    }

    /** Takes a journey back: where the party was, what it explored and the time it took. */
    @PostMapping("/{journeyId}/undo")
    public void undo(@PathVariable UUID sessionId, @PathVariable UUID mapId, @PathVariable UUID journeyId,
                     ParticipantPrincipal actor) {
        journeys.undo(actor, sessionId, mapId, journeyId).forEach(publisher.to(sessionId));
        dice.undo(sessionId, actor.participantId(), journeyId)
                .ifPresent(line -> publisher.publishRoll(sessionId, BoardEvent.rolled(line)));
    }

    private JourneyDto publish(UUID sessionId, ParticipantPrincipal actor, Journeys.Step step) {
        step.events().forEach(publisher.to(sessionId));
        step.lines().forEach(line -> publisher.publishRoll(sessionId, BoardEvent.rolled(dice.note(sessionId,
                new DiceRolls.Noted(line.id(), actor.participantId(), null, line.hidden(), List.of()), null, 0, 0,
                (_, _) -> line.text()).roll())));
        return step.journey();
    }
}
