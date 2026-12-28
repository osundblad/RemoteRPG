package se.eris.rrpg.remoterpg.web;

import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.CreatureRollDto;
import se.eris.rrpg.remoterpg.dto.CreatureRollRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.CampaignTables;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.util.List;
import java.util.UUID;

/** The campaign's creature library, which only the GM reads, changes and rolls. */
@RestController
@RequestMapping("/api")
public class CreatureController {

    private final CampaignCreatures creatures;
    private final CampaignTables tables;
    private final BoardEventPublisher publisher;
    private final LargeAnswers answers;

    public CreatureController(CampaignCreatures creatures, CampaignTables tables, BoardEventPublisher publisher,
                              LargeAnswers answers) {
        this.answers = answers;
        this.creatures = creatures;
        this.tables = tables;
        this.publisher = publisher;
    }

    /** GM: the campaign's creatures, by name. */
    @GetMapping("/sessions/{sessionId}/creatures")
    public List<CreatureDto> list(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return creatures.list(actor, sessionId);
    }

    /**
     * GM: adds, changes and removes creatures, and returns the library as stored. The hit location tables the creatures
     * hit on that the campaign lacks are added with them; everybody gets the hit point settings again when any was.
     */
    @PutMapping("/sessions/{sessionId}/creatures")
    public List<CreatureDto> update(@PathVariable UUID sessionId, @RequestBody UpdateCreaturesRequest request,
                                    ParticipantPrincipal actor) {
        CampaignCreatures.Saved saved = creatures.update(actor, sessionId, request);
        if (saved.hitPoints() != null) {
            publisher.publish(sessionId, saved.hitPoints());
        }
        return saved.library();
    }

    /**
     * GM: form texts filled in on the campaign's linked table projects, each as many times as asked, or what is wrong
     * with one (see {@link CampaignTables#rollForms}): a list of {@link CreatureRollDto}. It changes
     * nothing, so it takes no turn of the campaign's ({@link TurnTaking}).
     */
    @PostMapping("/sessions/{sessionId}/creatures/roll")
    public ResponseEntity<InputStreamResource> roll(@PathVariable UUID sessionId,
                                                    @RequestBody(required = false) CreatureRollRequest request,
                                                    GeneratorUser user) {
        Authorization.requireGm(user.actor(), sessionId); // before it waits for a place
        CampaignTables.requireRollable(request);
        return answers.of(user, () -> 0, () -> tables.rollForms(user.actor(), sessionId, request));
    }
}
