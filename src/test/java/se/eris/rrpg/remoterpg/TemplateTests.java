package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.TemplateClearCommand;
import se.eris.rrpg.remoterpg.dto.TemplateCommand;
import se.eris.rrpg.remoterpg.dto.TemplateDto;
import se.eris.rrpg.remoterpg.dto.TemplateShape;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * Area templates: anyone places one on a map they can see and everybody sees a player's; a game master's stays with
 * the game masters until they show it, and a game master may take away another's. Nothing of it is stored.
 */
@ApplicationTest
class TemplateTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    MapService maps;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Template campaign", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = made.player();
    }

    private static TemplateCommand cone(boolean ended, boolean shown) {
        return new TemplateCommand(TemplateShape.CONE, 70.0, 105.004, null, null, 490.0, 105.0, 4.0, ended, shown,
                null, null);
    }

    private static TemplateCommand sized(Double size, Integer originSize) {
        return new TemplateCommand(TemplateShape.CIRCLE, 70.0, 70.0, originSize, null, 140.0, 70.0, size, true,
                false, null, null);
    }

    private static TemplateCommand cleared(boolean shown) {
        return new TemplateCommand(null, null, null, null, null, null, null, null, null, shown, null, null);
    }

    @Test
    void aPlayersTemplateGoesToEverybody_asIsAndRounded() {
        BoardEvent event = drawingCommands.template(player, sessionId, mapId, cone(false, false));

        assertThat(event.type()).isEqualTo(EventType.TEMPLATE_PLACED);
        assertThat(event.mapId()).isEqualTo(mapId);
        assertThat(event.template()).isEqualTo(new TemplateDto(player.participantId(), TemplateShape.CONE, 70.0,
                105.0, null, null, 490.0, 105.0, 4.0, false, true, null, 0, 0));
        assertThat(filter.forPlayers(event)).isEqualTo(event);
    }

    @Test
    void aTemplateFromAToken_namesItsFootprint() {
        UUID dragon = UUID.randomUUID();
        BoardEvent event = drawingCommands.template(player, sessionId, mapId, new TemplateCommand(
                TemplateShape.CIRCLE, 105.0, 105.0, 3, dragon, 105.0, 105.0, 1.0, true, false, null, null));

        assertThat(event.template().originSize()).isEqualTo(3);
        assertThat(event.template().originTokenId()).isEqualTo(dragon);
        assertThat(event.template().ended()).isTrue();
    }

    @Test
    void aGameMastersTemplateStaysWithTheGameMasters_untilShown() {
        BoardEvent hidden = drawingCommands.template(gm, sessionId, mapId, cone(true, false));
        assertThat(hidden.template().shown()).isFalse();
        assertThat(filter.forPlayers(hidden)).isNull();

        BoardEvent shown = drawingCommands.template(gm, sessionId, mapId, cone(true, true));
        assertThat(shown.template().shown()).isTrue();
        assertThat(filter.forPlayers(shown)).isEqualTo(shown);
    }

    @Test
    void aTemplateWithoutAShapeIsTakenAway_forThoseWhoSawIt() {
        BoardEvent cleared = drawingCommands.template(player, sessionId, mapId, cleared(false));
        assertThat(cleared.template()).isEqualTo(TemplateDto.cleared(player.participantId(), true, null));
        assertThat(cleared.template().shape()).isNull();
        assertThat(filter.forPlayers(cleared)).isEqualTo(cleared);

        assertThat(filter.forPlayers(drawingCommands.template(gm, sessionId, mapId, cleared(false)))).isNull();
        BoardEvent shownCleared = drawingCommands.template(gm, sessionId, mapId, cleared(true));
        assertThat(filter.forPlayers(shownCleared)).isEqualTo(shownCleared);
    }

    @Test
    void aGameMasterTakesAwayAnothersTemplate_thePlayersHearingOfItWhenTheySawIt() {
        BoardEvent event = drawingCommands.clearTemplate(gm, sessionId, mapId,
                new TemplateClearCommand(player.participantId(), true));

        assertThat(event.type()).isEqualTo(EventType.TEMPLATE_PLACED);
        assertThat(event.template()).isEqualTo(TemplateDto.cleared(player.participantId(), true,
                gm.participantId()));
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(filter.forPlayers(drawingCommands.clearTemplate(gm, sessionId, mapId,
                new TemplateClearCommand(gm.participantId(), null)))).isNull();
    }

    @Test
    void onlyAGameMasterTakesAwayAnothersTemplate_andSaysWhose() {
        refused(() -> drawingCommands.clearTemplate(player, sessionId, mapId,
                new TemplateClearCommand(gm.participantId(), true)), HttpStatus.FORBIDDEN,
                "Only the game master can do that");
        refused(() -> drawingCommands.clearTemplate(gm, sessionId, mapId, new TemplateClearCommand(null, true)),
                HttpStatus.BAD_REQUEST, "Whose template is missing");
    }

    @Test
    void templatesOnAHiddenMapStayWithTheGm() {
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        assertThat(filter.forPlayers(drawingCommands.template(gm, sessionId, cellar, cone(true, true)))).isNull();
        refused(() -> drawingCommands.template(player, sessionId, cellar, cone(true, false)), HttpStatus.NOT_FOUND,
                "Map not found");
    }

    @Test
    void refusesTemplatesOffTheBoard_orHalfGiven() {
        refused(() -> drawingCommands.template(gm, sessionId, mapId, new TemplateCommand(TemplateShape.LINE,
                Double.NaN, 0.0, null, null, 10.0, 10.0, 2.0, false, false, null, null)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
        refused(() -> drawingCommands.template(gm, sessionId, mapId, new TemplateCommand(TemplateShape.LINE,
                0.0, 0.0, null, null, null, 10.0, 2.0, false, false, null, null)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
    }

    /** A dragon breathing from 8 squares up, at a harpy 2 squares below the ground: the viewers get both heights. */
    @Test
    void theHeightsOfItsEndsGoAlong() {
        BoardEvent event = drawingCommands.template(gm, sessionId, mapId, new TemplateCommand(TemplateShape.CONE,
                70.0, 105.0, 2, UUID.randomUUID(), 490.0, 105.0, 6.0, true, true, 8, -2));

        assertThat(event.template().originElevation()).isEqualTo(8);
        assertThat(event.template().towardElevation()).isEqualTo(-2);
        assertThat(filter.forPlayers(event).template().originElevation()).isEqualTo(8);
    }

    @Test
    void refusesEndsFurtherFromTheGroundThanATokenMayBe() {
        refused(() -> drawingCommands.template(gm, sessionId, mapId, new TemplateCommand(TemplateShape.CONE,
                70.0, 105.0, null, null, 490.0, 105.0, 6.0, true, true, 1000, null)), HttpStatus.BAD_REQUEST,
                "Above the ground must be between -999 and 999 squares");
    }

    @ParameterizedTest
    @ValueSource(doubles = {0, 0.05, 100.01, -1, Double.NaN, Double.POSITIVE_INFINITY})
    void aTemplateReachesATenthOfASquare_toAHundredSquares(double size) {
        refused(() -> drawingCommands.template(player, sessionId, mapId, sized(size, null)), HttpStatus.BAD_REQUEST,
                "A template is 0.1 to 100 squares");
    }

    @Test
    void aTemplateHasASize_andStartsFromAFootprintOfATokensSize() {
        assertThat(drawingCommands.template(player, sessionId, mapId, sized(0.1, 1)).template().size())
                .isEqualTo(0.1);
        assertThat(drawingCommands.template(player, sessionId, mapId, sized(100.0, 4)).template().size())
                .isEqualTo(100.0);
        refused(() -> drawingCommands.template(player, sessionId, mapId, sized(null, null)), HttpStatus.BAD_REQUEST,
                "A template is 0.1 to 100 squares");
        refused(() -> drawingCommands.template(player, sessionId, mapId, sized(2.0, 0)), HttpStatus.BAD_REQUEST,
                "A template starts from a footprint of 1 to 4 squares");
        refused(() -> drawingCommands.template(player, sessionId, mapId, sized(2.0, 5)), HttpStatus.BAD_REQUEST,
                "A template starts from a footprint of 1 to 4 squares");
    }

    @Test
    void aLineOfFireReachesAcrossTheLargestMap_andMayBeNothingLong() {
        for (double length : new double[]{0, 0.05, 150.5, 300}) {
            BoardEvent event = drawingCommands.template(player, sessionId, mapId, lineOfFire(length));
            assertThat(event.template().shape()).isEqualTo(TemplateShape.LINE_OF_FIRE);
            assertThat(event.template().size()).isEqualTo(length);
        }
    }

    @ParameterizedTest
    @ValueSource(doubles = {-0.01, 300.01, Double.NaN, Double.NEGATIVE_INFINITY})
    void aLineOfFireIsNoLongerThanTheLargestMapHolds(double length) {
        refused(() -> drawingCommands.template(player, sessionId, mapId, lineOfFire(length)), HttpStatus.BAD_REQUEST,
                "A line of fire is 0 to 300 squares long");
    }

    private static TemplateCommand lineOfFire(double length) {
        return new TemplateCommand(TemplateShape.LINE_OF_FIRE, 105.0, 105.0, 1, null, 1225.0, 245.0, length, true,
                false, null, null);
    }

    @Test
    void whatIsLeftOutIsNo() {
        BoardEvent event = drawingCommands.template(gm, sessionId, mapId, new TemplateCommand(TemplateShape.SQUARE,
                0.0, 0.0, null, null, 70.0, 70.0, 1.0, null, null, null, null));

        assertThat(event.template().ended()).isFalse();
        assertThat(event.template().shown()).isFalse();
    }
}
