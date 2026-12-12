package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.dto.CampaignTablesProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorFormRollRequest;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.UUID;

/**
 * The table projects a campaign links to (its rules' {@code tablesProjectIds}, which its derived values roll on), as
 * its GMs use them: linking a project gives every GM of the campaign the use of its tables and forms, whoever owns it
 * and whether it is public or not, as the derived values roll on it for anybody. The library creatures that roll a form
 * roll it here.
 */
@Service
public class CampaignTables {

    private final GameSessionRepository sessions;
    private final GeneratorService generator;
    private final GeneratorRolls rolls;

    public CampaignTables(GameSessionRepository sessions, GeneratorService generator, GeneratorRolls rolls) {
        this.sessions = sessions;
        this.generator = generator;
        this.rolls = rolls;
    }

    /**
     * GM: the projects the campaign links to, in its order, each with the names of its tables and its forms; one that
     * is gone has no name, tables or forms.
     */
    @Transactional(readOnly = true)
    public List<CampaignTablesProjectDto> projects(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        return linked(sessionId).stream().map(generator::linkedProject).toList();
    }

    /**
     * GM: the form of a project the campaign links to, filled in as many times as asked (1 to 100), each with rolls of
     * its own, as the generator's own roll of the form fills it in and refuses it. 404 when the campaign does not link
     * to the project, or the project or the form is gone. No transaction is held while the form is filled in.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public List<String> rollForm(ParticipantPrincipal actor, UUID sessionId, UUID projectId, String name,
                                 GeneratorFormRollRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (!linked(sessionId).contains(projectId)) {
            throw Errors.notFound("The campaign does not link to that table project");
        }
        return rolls.rollLinkedForm(projectId, name, request);
    }

    private List<UUID> linked(UUID sessionId) {
        return sessions.require(sessionId).getRules().tablesProjectIds();
    }
}
