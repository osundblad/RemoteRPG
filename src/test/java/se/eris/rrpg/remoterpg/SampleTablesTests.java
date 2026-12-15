package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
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
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SampleTables;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;


/** The sample tables of systems/ come with the app, and a game master starts a project from them. */
@ApplicationTest
class SampleTablesTests {

    private static final String OWNER = "gm@example.com";
    private static final String DND = "Drakar & Demoner";

    @Autowired
    SampleTables samples;
    @Autowired
    GeneratorService generator;
    @Autowired
    GeneratorRolls rolls;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Samples", "GM"), null);
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(info.joinCode(), "Alice", null), null).info();
        player = new ParticipantPrincipal(joined.participantId(), joined.sessionId(), joined.role());
    }

    @Test
    void listsTheSampleSetsOfTheSystemsThatHaveTables() {
        // systems/Drakar & Demoner/tables: six tables (.json) and 128 forms (.yaml, in its forms folder: the crocodile,
        // the 56 creatures of Monsterbok II and the eleven bodies other than the humanoid, for campaigns to copy, and
        // in forms/djur the 60 animals of Monster bok I); RuneQuest has none yet.
        assertThat(samples.list(gm)).containsExactly(new SampleSetDto(DND, 6, 128));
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
                .hasSize(128)
                .contains("krokodil.yaml", "orch.yaml", "titan.yaml", "älva.yaml", "varg.yaml", "stor val.yaml",
                        "Kentaurer.yaml", "Serpenter.yaml", "Fiskar och valar.yaml", "Bläckfiskar.yaml")
                .doesNotContain("orch normal.yaml", "orch ledare.yaml");
        assertThat(rolls.roll(gm, OWNER, project, new GeneratorRollRequest(tables.getFirst().name(), 1, List.of(),
                "value=20"))).hasSize(1);
        assertThat(generator.table(gm, OWNER, project, "orchmöte").warnings()).isEmpty();
        assertThat(rolls.roll(gm, OWNER, project, Dtos.generatorRoll("orchmöte", 10, List.of())))
                .allSatisfy(roll -> {
                    // Monsterbok II's Orch, the leader of a band too: one more than its warriors.
                    long orcs = roll.made().size();
                    assertThat(roll.result()).isIn(orcs == 1
                            ? List.of("En ensam vilsen orch")
                            : List.of(orcs + " orch scouter", orcs + " orch krigare",
                                    (orcs - 1) + " orch krigare och en ledare"));
                    assertThat(roll.made()).allSatisfy(m -> {
                        assertThat(m.form()).isEqualTo("orch.yaml");
                        assertThat(m.text()).startsWith("type: NPC\nname: Orch\ndescription: |\n")
                                .doesNotContain("${", "$[", "labels:");
                    });
                });
    }

    @Test
    void refusesASetThereIsNoneOfAndPlayers() {
        refused(() -> samples.files("Nothing"), HttpStatus.NOT_FOUND, "No sample tables called Nothing");
        refused(() -> samples.list(player), HttpStatus.FORBIDDEN, "Only the game master");
    }
}
