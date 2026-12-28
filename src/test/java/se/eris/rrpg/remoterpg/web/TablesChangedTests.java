package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.HeavyWorkProbe;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SampleTables;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TableRefreshesProbe;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.StoreProbe;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * When a table project changes, or goes, the sheets of the campaigns whose derived values roll on its tables are sent
 * again: each campaign's in its turn, so they go out in the order of the campaign's changes.
 */
@ApplicationTest
class TablesChangedTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    CharacterSheets sheets;
    @Autowired
    GeneratorService generator;
    @Autowired
    GeneratorRolls rolls;
    @Autowired
    SampleTables samples;
    @Autowired
    CampaignOrder order;

    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    /** The sheets published, each with whether the campaign's turn was taken while it was. */
    private final List<Published> published = new ArrayList<>();
    private GeneratorController controller;
    private ParticipantPrincipal gm;
    private UUID project;

    private record Published(CharacterSheets.Change change, boolean inTurn) {
    }

    @BeforeEach
    void setUp() {
        doAnswer(invocation -> {
            CharacterSheets.Change change = invocation.getArgument(0);
            published.add(new Published(change, StoreProbe.turnTaken(order, change.sessionId())));
            return null;
        }).when(publisher).publishSheet(any());
        controller = new GeneratorController(generator, rolls, sheets, publisher, samples,
                mock(ExportDownloads.class), HeavyWorkProbe.heavyWork(Duration.ofSeconds(10)),
                TableRefreshesProbe.atOnce(), mock(LargeAnswers.class));

        SessionInfo info = sessions.create(new CreateSessionRequest("Tables", "GM"), null);
        gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        UUID mapId = board(snapshots, gm, gm.sessionId()).maps().getFirst().id();
        UUID hero = tokenCommands.addToken(gm, gm.sessionId(), mapId, Dtos.addToken(TokenType.PC, "Hero", null,
                35, 35, "#ff0000", null, null)).token().id();
        // Without the sign-in gate every project is the local owner's, as the controller finds it
        project = generator.create(gm, GeneratorOwner.LOCAL,
                new GeneratorProjectRequest("Rules " + UUID.randomUUID(), "", false)).id();
        generator.upload(gm, GeneratorOwner.LOCAL, project, Map.of("bonus.json5", """
                {table: {name: 'bonus', type: 'range', value: '$value', entries: [{range: '*-*', result: '+1'}]}}"""
                .getBytes(StandardCharsets.UTF_8)), false);
        campaignStats.update(gm, gm.sessionId(), Dtos.updateCampaignStats(
                board(snapshots, gm, gm.sessionId()).stats(), null,
                List.of(new DerivedValue("Bonus", "stats", "$[bonus value=1]")), List.of(project)),
                GeneratorOwner.LOCAL);
        sheets.replace(gm, gm.sessionId(), hero, Dtos.sheetInput(Map.of(), null, null, null, null, null, null, null));
    }

    @Test
    void deletingTheProjectSendsTheSheetsThatRolledOnIt_inTheCampaignsTurn() {
        controller.delete(project, new GeneratorUser(gm, GeneratorOwner.LOCAL));

        assertThat(published).singleElement().satisfies(sent -> {
            assertThat(sent.inTurn()).as("in the campaign's turn").isTrue();
            assertThat(sent.change().sessionId()).isEqualTo(gm.sessionId());
            assertThat(sent.change().sheet().sheet().values()).extracting(CharacterSheetDto.Value::error)
                    .containsExactly("The tables project is gone");
        });
        assertThat(StoreProbe.turnTaken(order, gm.sessionId())).as("given back").isFalse();
    }

    @Test
    void deletingATableSendsTheSheetsThatRolledOnIt_inTheCampaignsTurn() {
        controller.deleteTable(project, "bonus", new GeneratorUser(gm, GeneratorOwner.LOCAL));

        assertThat(published).singleElement().satisfies(sent -> {
            assertThat(sent.inTurn()).as("in the campaign's turn").isTrue();
            assertThat(sent.change().sheet().sheet().values()).extracting(CharacterSheetDto.Value::error)
                    .singleElement().asString().contains("bonus");
        });
    }

    /** A campaign told to have been sent old sheets is sent them once more, and only that campaign. */
    @Test
    void sheetsThatMayBeOldAreSentOnceMore() {
        CharacterSheets outdated = mock(CharacterSheets.class);
        doAnswer(invocation -> {
            invocation.<Consumer<UUID>>getArgument(2).accept(gm.sessionId());
            return List.of();
        }).when(outdated).refreshForTables(any(), any(), any());
        GeneratorController telling = new GeneratorController(generator, rolls, outdated, publisher, samples,
                mock(ExportDownloads.class), HeavyWorkProbe.heavyWork(Duration.ofSeconds(10)),
                TableRefreshesProbe.atOnce(), mock(LargeAnswers.class));

        telling.deleteTable(project, "bonus", new GeneratorUser(gm, GeneratorOwner.LOCAL));

        verify(outdated).refreshCampaign(eq(gm.sessionId()), any(), any());
    }
}
