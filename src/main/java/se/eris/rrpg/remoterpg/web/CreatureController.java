package se.eris.rrpg.remoterpg.web;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;

import java.util.List;
import java.util.UUID;

/** The campaign's creature library, which only the GM reads and changes. */
@RestController
@RequestMapping("/api")
public class CreatureController {

    private final CampaignCreatures creatures;

    public CreatureController(CampaignCreatures creatures) {
        this.creatures = creatures;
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
}
