package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EncounterDto;
import se.eris.rrpg.remoterpg.dto.JourneyDto;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import se.eris.rrpg.remoterpg.service.Journeys;
import se.eris.rrpg.remoterpg.service.TravelEncounters;
import se.eris.rrpg.remoterpg.store.PlayState;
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
    private final TravelEncounters encounters;
    private final HeavyWork heavy;
    private final PlayState state;
    private final LetIn letIn;

    public JourneyController(BoardEventPublisher publisher, Journeys journeys, DiceRolls dice,
                             CommandThrottles throttles, TravelEncounters encounters, HeavyWork heavy,
                             PlayState state, LetIn letIn) {
        this.heavy = heavy;
        this.state = state;
        this.letIn = letIn;
        this.encounters = encounters;
        this.publisher = publisher;
        this.journeys = journeys;
        this.dice = dice;
        this.throttles = throttles;
    }

    /**
     * What the party would meet along a route, rolled for each of its hexes, told to the GMs alone, in the Dice log too.
     * Nobody moves. Rolling may take seconds, so it takes no turn of the campaign's ({@link TurnTaking}); the line does,
     * once it is all rolled, and only while the GM still is one.
     */
    @PostMapping("/encounters")
    public @NonNull List<EncounterDto> encounters(@PathVariable UUID sessionId, @PathVariable UUID mapId,
                                                  @RequestBody TravelCommand route, GeneratorUser user,
                                                  HttpServletRequest request) {
        ParticipantPrincipal actor = user.actor();
        Authorization.requireGm(actor, sessionId); // before it waits for a place
        throttles.logged(actor.participantId());
        List<EncounterDto> met = heavy.of(user, () -> encounters.roll(actor, sessionId, mapId, route));
        if (!met.isEmpty()) {
            state.inCampaignTurn(sessionId, () -> {
                letIn.require(request); // the GM may be none any more, after the roll and the wait for the turn
                return TravelEncounters.line(met, route.hexes().size());
            }, line -> note(sessionId, actor, null, line, true));
        }
        return met;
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
        step.lines().forEach(line -> note(sessionId, actor, line.id(), line.text(), line.hidden()));
        return step.journey();
    }

    private void note(UUID sessionId, ParticipantPrincipal actor, @Nullable UUID id, String text, boolean hidden) {
        publisher.publishRoll(sessionId, BoardEvent.rolled(dice.note(sessionId,
                new DiceRolls.Noted(id, actor.participantId(), null, hidden, List.of()), null, 0, 0,
                (_, _) -> text).roll()));
    }
}
