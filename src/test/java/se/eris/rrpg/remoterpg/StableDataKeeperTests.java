package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.DevContainersConfiguration.StableDataKeeper;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GeneratorProject;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.GeneratorProjectRepository;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The development server keeps only the campaigns and table projects named with the prefix. */
class StableDataKeeperTests {

    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final GeneratorProjectRepository projects = mock(GeneratorProjectRepository.class);
    private final SessionService sessionService = mock(SessionService.class);
    private final GeneratorService generator = mock(GeneratorService.class);

    private StableDataKeeper keeper(String prefix) {
        return new StableDataKeeper(sessions, projects, sessionService, generator, prefix);
    }

    private static GameSession campaign(String name) {
        GameSession session = mock(GameSession.class);
        when(session.getId()).thenReturn(UUID.randomUUID());
        when(session.getName()).thenReturn(name);
        return session;
    }

    private static GeneratorProject project(String name) {
        GeneratorProject project = mock(GeneratorProject.class);
        when(project.getId()).thenReturn(UUID.randomUUID());
        when(project.getName()).thenReturn(name);
        return project;
    }

    @ParameterizedTest(name = "[{0}] kept: {1}")
    @CsvSource(value = {"stable game|true", "Stable|true", "  STABLE tables|true", "stabile|false", "my stable|false",
            "''|false"}, delimiter = '|')
    void keepsNamesThatStartWithThePrefixIgnoringCase(String name, boolean kept) {
        assertThat(keeper("stable").kept(name)).isEqualTo(kept);
    }

    @Test
    void nothingIsKeptWithoutAName() {
        assertThat(keeper("stable").kept(null)).isFalse();
    }

    @Test
    void deletesTheCampaignsAndProjectsNotNamedWithThePrefix() {
        GameSession stableCampaign = campaign("Stable orcs");
        GameSession testCampaign = campaign("Test");
        GeneratorProject stableProject = project("stable tables");
        GeneratorProject oldProject = project("Old");
        when(sessions.findAll()).thenReturn(List.of(stableCampaign, testCampaign));
        when(projects.findAll()).thenReturn(List.of(stableProject, oldProject));

        keeper("stable").deleteAllButStable();

        verify(sessionService).deleteCampaign(testCampaign.getId());
        verify(sessionService, never()).deleteCampaign(stableCampaign.getId());
        verify(generator).deleteProject(oldProject.getId());
        verify(generator, never()).deleteProject(stableProject.getId());
    }

    @Test
    void anotherPrefixCanBeSet() {
        GameSession keep = campaign("Keep me");
        GameSession stable = campaign("stable");
        when(sessions.findAll()).thenReturn(List.of(keep, stable));
        when(projects.findAll()).thenReturn(List.of());

        keeper(" Keep ").deleteAllButStable();

        verify(sessionService).deleteCampaign(stable.getId());
        verify(sessionService, never()).deleteCampaign(keep.getId());
    }
}
