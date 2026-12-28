package se.eris.rrpg.remoterpg.web;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.SampleSetRequest;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.CampaignTables;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.GeneratorRolls;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import se.eris.rrpg.remoterpg.service.HeavyWorkProbe;
import se.eris.rrpg.remoterpg.service.Journeys;
import se.eris.rrpg.remoterpg.service.SampleTables;
import se.eris.rrpg.remoterpg.service.TableRefreshesProbe;
import se.eris.rrpg.remoterpg.service.TravelEncounters;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.CommandThrottles;

import java.io.ByteArrayOutputStream;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The requests that may take seconds take a place of {@link HeavyWork}, and the others do not wait for one. */
class HeavyWorkRoutesTests {

    private static final UUID ID = UUID.randomUUID();
    private static final GeneratorUser USER = new GeneratorUser(
            new ParticipantPrincipal(UUID.randomUUID(), ID, Role.GM), GeneratorOwner.ofUser(UUID.randomUUID()));

    /** Refuses at once who finds no place. */
    private final HeavyWork heavy = HeavyWorkProbe.heavyWork(Duration.ZERO);
    private final ExportDownloads exports = mock(ExportDownloads.class);
    private final GeneratorService projects = mock(GeneratorService.class);
    private final GeneratorController generator = new GeneratorController(projects,
            mock(GeneratorRolls.class), mock(CharacterSheets.class), mock(BoardEventPublisher.class),
            mock(SampleTables.class), exports, heavy, TableRefreshesProbe.atOnce());
    private final CampaignTablesController tables = new CampaignTablesController(mock(CampaignTables.class), heavy);
    private final CreatureController creatures = new CreatureController(mock(CampaignCreatures.class),
            mock(CampaignTables.class), mock(BoardEventPublisher.class), heavy);

    private final JourneyController journeys = new JourneyController(mock(BoardEventPublisher.class),
            mock(Journeys.class), mock(DiceRolls.class), mock(CommandThrottles.class), mock(TravelEncounters.class), heavy,
            mock(PlayState.class), mock(LetIn.class));

    private enum Route {
        SAMPLES, TABLE, VARIABLES, SAVE_TABLE, TEXTS, FORM, CREATE_FORM, SAVE_FORM, ROLL_FORM, ROLL, UPLOAD, DOWNLOAD,
        CAMPAIGN_PROJECTS, CAMPAIGN_FORM, CREATURES, ENCOUNTERS
    }

    @BeforeEach
    void setUp() throws Exception {
        when(projects.projectName(any(), any(), any())).thenReturn("Rules");
        doAnswer(invocation -> {
            invocation.<ExportDownloads.Archive>getArgument(3).writeTo(new ByteArrayOutputStream());
            return null;
        }).when(exports).send(any(), any(), any(), any(), any());
    }

    private void ask(Route route) throws Exception {
        switch (route) {
            case SAMPLES -> generator.addSamples(ID, new SampleSetRequest("Rules"), USER);
            case TABLE -> generator.table(ID, "loot", USER);
            case VARIABLES -> generator.tableVariables(ID, "loot", USER);
            case SAVE_TABLE -> generator.saveTable(ID, "loot", null, USER);
            case TEXTS -> generator.texts(ID, USER);
            case FORM -> generator.form(ID, "orc.yaml", USER);
            case CREATE_FORM -> generator.createForm(ID, null, USER);
            case SAVE_FORM -> generator.saveForm(ID, "orc.yaml", null, USER);
            case ROLL_FORM -> generator.rollForm(ID, "orc.yaml", null, USER);
            case ROLL -> generator.roll(ID, null, USER);
            case UPLOAD -> generator.upload(ID, List.of(), false, null, null, null, USER);
            case DOWNLOAD -> generator.download(ID, USER, null, null);
            case CAMPAIGN_PROJECTS -> tables.projects(ID, USER);
            case CAMPAIGN_FORM -> tables.rollForm(ID, ID, "orc.yaml", null, USER);
            case CREATURES -> creatures.roll(ID, null, USER);
            case ENCOUNTERS -> journeys.encounters(ID, ID, null, USER, null);
        }
    }

    /** Asks while the user has as much under way as they may. */
    private void whileBusy(int places, Runnable ask) throws Exception {
        if (places == 0) {
            ask.run();
            return;
        }
        heavy.<Boolean, Exception>of(USER, () -> {
            whileBusy(places - 1, ask);
            return true;
        });
    }

    @ParameterizedTest
    @EnumSource
    void whatMayTakeLongIsRefusedWhileTheUserHasEnoughUnderWay(Route route) throws Exception {
        assertThatCode(() -> ask(route)).doesNotThrowAnyException();

        whileBusy(HeavyWorkProbe.OF_EACH, () -> assertThatThrownBy(() -> ask(route))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode())
                                .isEqualTo(HttpStatus.TOO_MANY_REQUESTS)));
    }

    /** Its rows take many times the memory its JSON does, so nobody who reads slowly is to hold on to them. */
    @ParameterizedTest
    @EnumSource(names = {"TABLE", "SAVE_TABLE"})
    void aTableIsWrittenWhileThereIsAPlaceForIt(Route route) throws Exception {
        AtomicBoolean written = new AtomicBoolean();
        when(projects.written(any())).thenAnswer(_ -> {
            assertThatThrownBy(() -> whileBusy(HeavyWorkProbe.OF_EACH, () -> {
            })).as("one of the user's places is taken").isInstanceOf(ResponseStatusException.class);
            written.set(true);
            return new byte[0];
        });

        ask(route);

        assertThat(written).isTrue();
    }

    @Test
    void theListsAreGivenAllTheSame() throws Exception {
        whileBusy(HeavyWorkProbe.OF_EACH, () -> assertThatCode(() -> {
            generator.myProjects(USER);
            generator.project(ID, USER);
            generator.tables(ID, USER);
            generator.forms(ID, USER);
        }).doesNotThrowAnyException());
    }

    /** Who may not roll in the campaign is told so, and does not wait first. */
    @Test
    void aPlayerIsRefusedBeforeAnyWait() throws Exception {
        GeneratorUser player = new GeneratorUser(new ParticipantPrincipal(UUID.randomUUID(), ID, Role.PLAYER),
                USER.owner());

        whileBusy(HeavyWorkProbe.OF_EACH, () -> {
            assertForbidden(() -> creatures.roll(ID, null, player));
            assertForbidden(() -> generator.roll(ID, null, player));
            assertForbidden(() -> generator.saveTable(ID, "loot", null, player));
            assertForbidden(() -> tables.rollForm(ID, ID, "orc.yaml", null, player));
            assertForbidden(() -> tables.projects(ID, player));
            assertForbidden(() -> journeys.encounters(ID, ID, null, player, null));
            assertForbidden(() -> creatures.roll(UUID.randomUUID(), null, USER));
        });
    }

    private static void assertForbidden(ThrowingCallable ask) {
        assertThatThrownBy(ask).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }
}
