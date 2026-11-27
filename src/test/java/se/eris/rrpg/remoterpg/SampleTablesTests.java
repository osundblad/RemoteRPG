package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorFormSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorTableSummaryDto;
import se.eris.rrpg.remoterpg.dto.GeneratorUploadResult;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SampleSetDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SampleTables;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The sample tables of systems/ come with the app, and a game master starts a project from them. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class SampleTablesTests {

    private static final String OWNER = "gm@example.com";
    private static final String DND = "Drakar & Demoner";

    @Autowired
    SampleTables samples;
    @Autowired
    GeneratorService generator;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Samples", "GM"));
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), joined.sessionId(), joined.role());
    }

    @Test
    void listsTheSampleSetsOfTheSystemsThatHaveTables() {
        // systems/Drakar & Demoner/tables: six tables (.json) and three forms (.yaml, in its forms folder); RuneQuest has
        // none yet.
        assertThat(samples.list(gm)).containsExactly(new SampleSetDto(DND, 6, 3));
    }

    @Test
    void addsASampleSetToAProjectAsUploadedFilesAllReadyToRoll() {
        UUID project = generator.create(gm, OWNER, new GeneratorProjectRequest("Mine", "", false)).id();

        GeneratorUploadResult result = generator.upload(gm, OWNER, project, samples.files(DND), false);

        assertThat(result.errors()).isEmpty();
        assertThat(result.toFix()).isEmpty();
        assertThat(result.undecided()).isEmpty();
        List<GeneratorTableSummaryDto> tables = generator.tables(gm, OWNER, project);
        assertThat(tables).hasSize(6).allSatisfy(t -> assertThat(t.problem()).isNull());
        assertThat(generator.forms(gm, OWNER, project)).extracting(GeneratorFormSummaryDto::name)
                .containsExactlyInAnyOrder("krokodil.yaml", "orch ledare.yaml", "orch normal.yaml");
        assertThat(generator.roll(gm, OWNER, project, new GeneratorRollRequest(tables.getFirst().name(), 1, List.of(),
                "value=20"))).hasSize(1);
        assertThat(generator.table(gm, OWNER, project, "orchmöte").warnings()).isEmpty();
        assertThat(generator.roll(gm, OWNER, project, Dtos.generatorRoll("orchmöte", 10, List.of())))
                .allSatisfy(roll -> {
                    long orcs = roll.made().stream().filter(m -> m.form().equals("orch normal.yaml")).count();
                    assertThat(roll.result()).isIn(orcs == 1
                            ? List.of("En ensam vilsen orch")
                            : List.of(orcs + " orch scouter", orcs + " orch krigare",
                                    orcs + " orch krigare och en ledare"));
                    assertThat(roll.made()).allSatisfy(m -> assertThat(m.text()).startsWith("type: NPC\nname: Orc")
                            .doesNotContain("${", "$["));
                    assertThat(roll.made()).hasSize((int) orcs + (roll.result().endsWith("och en ledare") ? 1 : 0));
                });
    }

    @Test
    void refusesASetThereIsNoneOfAndPlayers() {
        assertThatThrownBy(() -> samples.files("Nothing")).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("No sample tables called Nothing");
        assertThatThrownBy(() -> samples.list(player)).isInstanceOf(ResponseStatusException.class);
    }
}
