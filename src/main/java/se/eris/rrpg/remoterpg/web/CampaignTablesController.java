package se.eris.rrpg.remoterpg.web;

import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.dto.CampaignTablesProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.service.CampaignTables;
import se.eris.rrpg.remoterpg.service.HeavyWork;

import java.util.List;
import java.util.UUID;

/** The table projects the campaign links to, which its GMs use whoever owns them (see {@link CampaignTables}). */
@RestController
@RequestMapping("/api/sessions/{sessionId}/table-projects")
public class CampaignTablesController {

    private final CampaignTables tables;
    private final HeavyWork heavy;
    private final LargeAnswers answers;

    public CampaignTablesController(CampaignTables tables, HeavyWork heavy, LargeAnswers answers) {
        this.answers = answers;
        this.heavy = heavy;
        this.tables = tables;
    }

    /**
     * GM: the linked projects, in the campaign's order, with the names of their tables and their forms: a list of
     * {@link CampaignTablesProjectDto}.
     */
    @GetMapping
    public ResponseEntity<InputStreamResource> projects(@PathVariable UUID sessionId, GeneratorUser user) {
        Authorization.requireGm(user.actor(), sessionId); // before it waits for a place
        return answers.of(user, () -> tables.size(user.actor(), sessionId),
                () -> tables.projects(user.actor(), sessionId));
    }

    /**
     * GM: a form of a linked project filled in {@code times} times, as the generator fills it in. It changes
     * nothing, so it takes no turn of the campaign's ({@link TurnTaking}).
     */
    @PostMapping("/{projectId}/forms/{name}/roll")
    public List<String> rollForm(@PathVariable UUID sessionId, @PathVariable UUID projectId, @PathVariable String name,
                                 @RequestBody(required = false) GeneratorFormRollRequest body,
                                 GeneratorUser user) {
        Authorization.requireGm(user.actor(), sessionId); // before it waits for a place
        return heavy.of(user, () -> tables.rollForm(user.actor(), sessionId, projectId, name, body));
    }
}
