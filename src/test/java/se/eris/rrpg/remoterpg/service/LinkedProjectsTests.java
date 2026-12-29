package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.UUID;

import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** How the projects a campaign links to are listed for its GMs. */
class LinkedProjectsTests {

    /** Asking for a size may take a connection, and reading a project keeps one until all of them are listed. */
    @Test
    void theSizesAreAskedForBeforeTheFirstProjectIsRead() {
        GameSession campaign = new GameSession("The River", "ABCDEF");
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        campaign.setRules(CampaignRules.DEFAULT.withTablesProjectIds(List.of(first, second)));
        GameSessionRepository sessions = mock(GameSessionRepository.class);
        when(sessions.require(campaign.getId())).thenReturn(campaign);
        GeneratorService generator = mock(GeneratorService.class);
        GeneratorRolls rolls = mock(GeneratorRolls.class);
        when(rolls.sizeOf(first)).thenReturn(1L);
        when(rolls.sizeOf(second)).thenReturn(2L);

        new CampaignTables(sessions, generator, rolls).projects(
                new ParticipantPrincipal(UUID.randomUUID(), campaign.getId(), Role.GM), campaign.getId());

        InOrder asked = inOrder(generator, rolls);
        asked.verify(rolls).sizeOf(first);
        asked.verify(rolls).sizeOf(second);
        asked.verify(generator).linkedProject(first, 1);
        asked.verify(generator).linkedProject(second, 2);
    }
}
