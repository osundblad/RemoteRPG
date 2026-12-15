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
import se.eris.rrpg.remoterpg.dto.MeasureCommand;
import se.eris.rrpg.remoterpg.dto.MeasureDto;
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
 * Measuring with the ruler: anyone measures on a map they can see and everybody sees a player's measure; a game
 * master's stays with the game masters until they show it. Nothing of it is stored.
 */
@ApplicationTest
class MeasureTests {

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
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Ruler campaign", "Alice");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = made.player();
    }

    private static MeasureCommand line(boolean ended, boolean shown) {
        return new MeasureCommand(35.0, 35.004, 245.0, 105.0, ended, shown, null, null);
    }

    @Test
    void aPlayersMeasureGoesToEverybody_asIsAndRounded() {
        BoardEvent event = drawingCommands.measure(player, sessionId, mapId, line(false, false));

        assertThat(event.type()).isEqualTo(EventType.MEASURED);
        assertThat(event.mapId()).isEqualTo(mapId);
        assertThat(event.measure()).isEqualTo(new MeasureDto(player.participantId(), 35.0, 35.0, 245.0, 105.0, false,
                true, 0, 0));
        assertThat(filter.forPlayers(event)).isEqualTo(event);
    }

    @Test
    void aGameMastersMeasureStaysWithTheGameMasters_untilShown() {
        BoardEvent hidden = drawingCommands.measure(gm, sessionId, mapId, line(true, false));
        assertThat(hidden.measure().shown()).isFalse();
        assertThat(hidden.measure().ended()).isTrue();
        assertThat(filter.forPlayers(hidden)).isNull();

        BoardEvent shown = drawingCommands.measure(gm, sessionId, mapId, line(true, true));
        assertThat(shown.measure().shown()).isTrue();
        assertThat(filter.forPlayers(shown)).isEqualTo(shown);
    }

    @Test
    void aMeasureWithoutPointsIsTakenAway_forThoseWhoSawIt() {
        BoardEvent cleared = drawingCommands.measure(player, sessionId, mapId,
                new MeasureCommand(null, null, null, null, false, false, null, null));
        assertThat(cleared.measure()).isEqualTo(new MeasureDto(player.participantId(), null, null, null, null, true,
                true, 0, 0));
        assertThat(filter.forPlayers(cleared)).isEqualTo(cleared);

        BoardEvent gmCleared = drawingCommands.measure(gm, sessionId, mapId,
                new MeasureCommand(null, null, null, null, false, false, null, null));
        assertThat(filter.forPlayers(gmCleared)).isNull();
        BoardEvent gmShownCleared = drawingCommands.measure(gm, sessionId, mapId,
                new MeasureCommand(null, null, null, null, false, true, null, null));
        assertThat(filter.forPlayers(gmShownCleared)).isEqualTo(gmShownCleared);
    }

    @Test
    void measuresOnAHiddenMapStayWithTheGm() {
        UUID cellar = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();

        assertThat(filter.forPlayers(drawingCommands.measure(gm, sessionId, cellar, line(false, true)))).isNull();
        refused(() -> drawingCommands.measure(player, sessionId, cellar, line(false, false)), HttpStatus.NOT_FOUND,
                "Map not found");
    }

    @Test
    void refusesMeasuresOffTheBoard_orHalfGiven() {
        refused(() -> drawingCommands.measure(gm, sessionId, mapId,
                new MeasureCommand(Double.NaN, 0.0, 10.0, 10.0, false, false, null, null)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
        refused(() -> drawingCommands.measure(gm, sessionId, mapId,
                new MeasureCommand(0.0, 0.0, null, 10.0, false, false, null, null)), HttpStatus.BAD_REQUEST,
                "Coordinate out of range");
    }

    @Test
    void whatIsLeftOutIsNo_andTheGround() {
        BoardEvent event = drawingCommands.measure(gm, sessionId, mapId,
                new MeasureCommand(0.0, 0.0, 70.0, 0.0, null, null, null, null));

        assertThat(event.measure().ended()).isFalse();
        assertThat(event.measure().shown()).isFalse();
        assertThat(event.measure().fromElevation()).isZero();
        assertThat(event.measure().toElevation()).isZero();
    }

    /**
     * From a PC on the ground to a bird 8 squares up: the heights go along as the measurer counted them, as the players
     * may not see the bird.
     */
    @Test
    void theHeightsOfItsEndsGoAlong() {
        BoardEvent event = drawingCommands.measure(player, sessionId, mapId,
                new MeasureCommand(35.0, 35.0, 245.0, 105.0, true, false, 0, 8));

        assertThat(event.measure()).isEqualTo(new MeasureDto(player.participantId(), 35.0, 35.0, 245.0, 105.0, true,
                true, 0, 8));
    }

    @ParameterizedTest
    @ValueSource(ints = {1000, -1000})
    void refusesEndsFurtherFromTheGroundThanATokenMayBe(int elevation) {
        refused(() -> drawingCommands.measure(player, sessionId, mapId,
                new MeasureCommand(35.0, 35.0, 245.0, 105.0, true, false, elevation, 0)), HttpStatus.BAD_REQUEST,
                "Above the ground must be between -999 and 999 squares");
    }
}
