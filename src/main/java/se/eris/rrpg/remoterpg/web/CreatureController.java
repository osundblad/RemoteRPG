package se.eris.rrpg.remoterpg.web;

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
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.CampaignTables;

import java.util.List;
import java.util.UUID;

/** The campaign's creature library, which only the GM reads, changes and rolls. */
@RestController
@RequestMapping("/api")
public class CreatureController {

    private final CampaignCreatures creatures;
    private final CampaignTables tables;

    public CreatureController(CampaignCreatures creatures, CampaignTables tables) {
        this.creatures = creatures;
        this.tables = tables;
    }

    /** GM: the campaign's creatures, by name. */
    @GetMapping("/sessions/{sessionId}/creatures")
    public List<CreatureDto> list(@PathVariable UUID sessionId, ParticipantPrincipal actor) {
        return creatures.list(actor, sessionId);
    }

    /** GM: adds, changes and removes creatures, and returns the library as stored. */
    @PutMapping("/sessions/{sessionId}/creatures")
    public List<CreatureDto> update(@PathVariable UUID sessionId, @RequestBody UpdateCreaturesRequest request,
                                    ParticipantPrincipal actor) {
        return creatures.update(actor, sessionId, request);
    }

    /**
     * GM: form texts filled in on the campaign's linked table projects, each as many times as asked, or what is wrong
     * with one (see {@link CampaignTables#rollForms}). Rolling is bounded in time (see RollBudget), so it may take the
     * campaign's turn as every change made over HTTP does.
     */
    @PostMapping("/sessions/{sessionId}/creatures/roll")
    public List<CreatureRollDto> roll(@PathVariable UUID sessionId,
                                      @RequestBody(required = false) CreatureRollRequest request,
                                      ParticipantPrincipal actor) {
        return tables.rollForms(actor, sessionId, request);
    }
}
