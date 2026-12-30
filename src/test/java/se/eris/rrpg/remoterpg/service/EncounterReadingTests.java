package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TravelEncounter;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorFormRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.PlayState;
import tools.jackson.databind.json.JsonMapper;

import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Rolling for what is met on the way reads a table project once, however many hexes are rolled on it, also one too
 * large to be kept (ParsedTables.MAX_PARSED).
 */
class EncounterReadingTests {

    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final GeneratorProjectRepository projects = mock(GeneratorProjectRepository.class);
    private final GeneratorTableRepository stored = mock(GeneratorTableRepository.class);
    private final TravelMaps travelMaps = mock(TravelMaps.class);

    @Test
    void oneRequestReadsALargeProjectOnce() {
        GeneratorProject project = new GeneratorProject("local", "GM", "Large");
        when(projects.findById(project.getId())).thenReturn(Optional.of(project));
        String entry = "{\"result\":\"" + "x".repeat(20_000) + "\"}";
        String large = "{\"name\":\"large\",\"entries\":["
                + String.join(",", Collections.nCopies(101, entry)) + "]}";
        when(stored.findStoredByProjectId(project.getId())).thenReturn(List.of(
                new GeneratorTableRepository.Stored("calm",
                        "{\"name\":\"calm\",\"entries\":[{\"result\":\" \"}]}", null, 60),
                new GeneratorTableRepository.Stored("large", large, null,
                        ParsedTables.MAX_PARSED + 1)));
        GameSession campaign = mock(GameSession.class);
        when(campaign.getRules()).thenReturn(CampaignRules.DEFAULT.withTablesProjectIds(List.of(project.getId())));
        when(sessions.require(gm.sessionId())).thenReturn(campaign);
        // A table that says nothing is not counted among the ten met: every hex of the longest route is rolled.
        when(travelMaps.encountersOn(any(), any(), any(), any())).thenReturn(Collections.nCopies(TravelMaps.MAX_ROUTE,
                new TravelEncounter(null, null, 100, project.getId(), "calm")));
        PlayState state = mock(PlayState.class);
        when(state.aside(ArgumentMatchers.<Supplier<Object>>any()))
                .thenAnswer(asked -> asked.<Supplier<?>>getArgument(0).get());
        CampaignTables tables = new CampaignTables(sessions, mock(GeneratorService.class), new GeneratorRolls(projects,
                stored, mock(GeneratorFormRepository.class), JsonMapper.builder().build(), new TableProjectChanges(),
                state, new CampaignOrder(), TestLimits.asBuilt(), new Processors()));

        new TravelEncounters(travelMaps, tables, () -> 1).roll(gm, gm.sessionId(), UUID.randomUUID(),
                new TravelCommand(List.of(1), TravelWay.FOOT, null));

        verify(stored, times(1)).findStoredByProjectId(project.getId());
    }
}
