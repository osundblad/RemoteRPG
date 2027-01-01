package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ResourceChangedDto;
import se.eris.rrpg.remoterpg.dto.ResourcesRequest;
import se.eris.rrpg.remoterpg.dto.RestDto;
import se.eris.rrpg.remoterpg.dto.RestRequest;
import se.eris.rrpg.remoterpg.dto.RestUndoRequest;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SetResourceRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.Rests;
import se.eris.rrpg.remoterpg.service.RulesUpdate;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.CommandThrottles;

import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * The campaign's resources (magic points, arrows, Bennies): the GM's list of them and of the rests that bring them
 * back, a character's spending and getting them, and the rests the GM gives the PCs. Changes of a resource everybody
 * sees, and the rests, go in the Dice log once saved.
 */
@RestController
@RequestMapping("/api")
public class ResourceController {

    /** The most PCs a rest's line in the Dice log names: the party of a travel map may be the PCs of many maps. */
    static final int MOST_NAMED = 100;

    private final BoardEventPublisher publisher;
    private final CampaignResources campaignResources;
    private final CharacterSheets characterSheets;
    private final Rests rests;
    private final DiceRolls dice;
    private final CommandThrottles throttles;

    public ResourceController(BoardEventPublisher publisher, CampaignResources campaignResources,
                              CharacterSheets characterSheets, Rests rests, DiceRolls dice,
                              CommandThrottles throttles) {
        this.publisher = publisher;
        this.campaignResources = campaignResources;
        this.characterSheets = characterSheets;
        this.rests = rests;
        this.dice = dice;
        this.throttles = throttles;
    }

    /** GM: saves the campaign's resources and rests and returns them as stored; the sheets are sent again. */
    @PutMapping("/sessions/{sessionId}/resources")
    public @NonNull ResourcesRequest updateResources(@PathVariable UUID sessionId,
                                                     @RequestBody ResourcesRequest request,
                                                     ParticipantPrincipal actor) {
        RulesUpdate update = campaignResources.update(actor, sessionId, request);
        publisher.publishRules(sessionId, update);
        return new ResourcesRequest(update.event().resources(), update.event().rests());
    }

    /**
     * Sets or adds to how much of a resource a token's character has (the GM any, a player their own PCs); for one
     * everybody sees, the change goes in the Dice log, on the caller's line of the last few seconds when there is one.
     */
    @PutMapping("/sessions/{sessionId}/tokens/{tokenId}/sheet/resource")
    public @NonNull ResourceChangedDto setResource(@PathVariable UUID sessionId, @PathVariable UUID tokenId,
                                                   @RequestBody SetResourceRequest request,
                                                   ParticipantPrincipal actor) {
        throttles.logged(actor.participantId());
        CharacterSheets.ResourceSet set = characterSheets.setResource(actor, sessionId, tokenId, request);
        publisher.publishSheet(set.change());
        if (set.undo() != null) {
            dice.undo(sessionId, actor.participantId(), set.undo()).ifPresent(line -> roll(sessionId, line));
        }
        CharacterSheets.ResourceLine line = set.line();
        if (line == null) {
            return new ResourceChangedDto(set.change().sheetFor(actor), null, null);
        }
        DiceRolls.NoteLine note = dice.note(sessionId,
                new DiceRolls.Noted(actor.participantId(), line.tokenId(), line.hidden()), line.key(), line.from(),
                line.to(), line::text);
        roll(sessionId, note.roll());
        return new ResourceChangedDto(set.change().sheetFor(actor), note.roll().id(), note.from());
    }

    /**
     * GM: gives the PCs on a map one of the campaign's rests; a line in the Dice log names them, {@link #MOST_NAMED} at
     * most, and another tells how it moved the in-game time on, when it did. With nobody to name only the GMs get the
     * first: for the players, a rest of NPCs they do not see is then no other than one of nobody.
     */
    @PostMapping("/sessions/{sessionId}/rest")
    public RestDto rest(@PathVariable UUID sessionId, @RequestBody RestRequest request, ParticipantPrincipal actor) {
        throttles.logged(actor.participantId());
        Rests.Done done = rests.rest(actor, sessionId, request);
        done.changes().forEach(publisher::publishSheet);
        RestDto rest = done.rest();
        List<RollDto.PcRoll> named = done.pcs().subList(0, Math.min(done.pcs().size(), MOST_NAMED));
        int more = done.pcs().size() - named.size();
        String text = named.isEmpty() ? rest.rest() : rest.rest() + ": "
                + named.stream().map(RollDto.PcRoll::name).collect(Collectors.joining(", "))
                + (more == 0 ? "" : String.format(Locale.US, " and %,d more", more));
        roll(sessionId, dice.note(sessionId,
                new DiceRolls.Noted(rest.undoId(), actor.participantId(), null, named.isEmpty(), named), null, 0, 0,
                (_, _) -> text).roll());
        done.parties().forEach(publisher.to(sessionId));
        TimeKeeper.Moved moved = done.time();
        if (moved != null) {
            moved.events().forEach(publisher.to(sessionId));
            roll(sessionId, dice.note(sessionId,
                    new DiceRolls.Noted(moved.id(), actor.participantId(), null, moved.hidden(), List.of()), null, 0,
                    0, (_, _) -> moved.line(rest.rest())).roll());
        }
        return rest;
    }

    /**
     * GM: takes back a rest, and the in-game time it moved on, striking their lines in the Dice log through; returns how
     * many sheets changed back.
     */
    @PostMapping("/sessions/{sessionId}/rest/undo")
    public int undoRest(@PathVariable UUID sessionId, @RequestBody RestUndoRequest request,
                        ParticipantPrincipal actor) {
        UUID id = request == null ? null : request.undoId();
        Rests.Undone undone = rests.undo(actor, sessionId, id);
        undone.changes().forEach(publisher::publishSheet);
        undone.events().forEach(publisher.to(sessionId));
        dice.undo(sessionId, actor.participantId(), id).ifPresent(line -> roll(sessionId, line));
        if (undone.timeId() != null) {
            dice.undo(sessionId, actor.participantId(), undone.timeId()).ifPresent(line -> roll(sessionId, line));
        }
        return undone.changes().size();
    }

    private void roll(UUID sessionId, RollDto roll) {
        publisher.publishRoll(sessionId, BoardEvent.rolled(roll));
    }
}
