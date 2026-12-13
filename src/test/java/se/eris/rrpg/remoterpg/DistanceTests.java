package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.Distances;
import se.eris.rrpg.remoterpg.domain.SquareScale;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapScaleCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.JsonColumn;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * How a campaign counts distances, as the ruler shows them: how long a square is and how its diagonals count, set by
 * the GM for the campaign, and a map's own square for a map of another scale (a land, a ship).
 */
@ApplicationTest
class DistanceTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    MapService maps;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID town;
    UUID land;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Campaign", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        town = campaign.mapId();
        player = campaign.player();
        land = maps.addMap(gm, sessionId, new AddMapCommand("Land")).map().id();
    }

    private MapBoardDto map(ParticipantPrincipal who, UUID mapId) {
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void aCampaignCountsSquaresOfOneAndAHalfMetres_eachDiagonalAsOne_conesAsWideAsLong_untilTheGmSaysOtherwise() {
        assertThat(board(snapshots, player, sessionId).settings().distances()).isEqualTo(Distances.DEFAULT);
        assertThat(Distances.DEFAULT.square()).isEqualTo(new SquareScale(1.5, "m"));
        assertThat(Distances.DEFAULT.diagonals()).isEqualTo(Distances.Diagonals.EACH_COUNTS_ONE);
        assertThat(Distances.DEFAULT.cones()).isEqualTo(Distances.Cones.DEGREES_53);
    }

    @Test
    void distancesSavedBeforeCones_haveConesAsWideAsLong() {
        String saved = """
                {"distances": {"square": {"size": 5, "unit": "ft"}, "diagonals": "ALTERNATE"}}""";

        assertThat(JsonColumn.RULES.read(saved).distances()).isEqualTo(new Distances(new SquareScale(5.0, "ft"),
                Distances.Diagonals.ALTERNATE, Distances.Cones.DEGREES_53));
    }

    @Test
    void theGmSetsTheCampaignsDistances_forEverybody_orTheDefaultsAgain() {
        Distances feet = new Distances(new SquareScale(5.0, " ft "), Distances.Diagonals.ALTERNATE,
                Distances.Cones.DEGREES_90);

        BoardEvent event = boardSettings.updateDistances(gm, sessionId, feet);

        assertThat(event.type()).isEqualTo(EventType.SETTINGS_CHANGED);
        Distances stored = new Distances(new SquareScale(5.0, "ft"), Distances.Diagonals.ALTERNATE,
                Distances.Cones.DEGREES_90);
        assertThat(event.settings().distances()).isEqualTo(stored);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(board(snapshots, player, sessionId).settings().distances()).isEqualTo(stored);

        // What is left out is the default's; nothing at all is the defaults.
        assertThat(boardSettings.updateDistances(gm, sessionId, new Distances(null, Distances.Diagonals.TRUE_DISTANCE,
                        null))
                .settings().distances()).isEqualTo(new Distances(SquareScale.DEFAULT, Distances.Diagonals.TRUE_DISTANCE,
                        Distances.Cones.DEGREES_53));
        assertThat(boardSettings.updateDistances(gm, sessionId, null).settings().distances())
                .isEqualTo(Distances.DEFAULT);
        // A blank unit counts the squares.
        assertThat(boardSettings.updateDistances(gm, sessionId, new Distances(new SquareScale(1.0, " "), null, null))
                .settings().distances().square().unit()).isEmpty();
    }

    @ParameterizedTest
    @EnumSource(Distances.Cones.class)
    void everyConeWidth_isSavedForEverybody_andStoredByItsName(Distances.Cones cones) {
        Distances distances = new Distances(null, null, cones);

        assertThat(boardSettings.updateDistances(gm, sessionId, distances).settings().distances().cones())
                .isEqualTo(cones);
        assertThat(board(snapshots, player, sessionId).settings().distances().cones()).isEqualTo(cones);
        String stored = JsonColumn.RULES.write(CampaignRules.DEFAULT.withDistances(distances));
        assertThat(stored).contains("\"" + cones.name() + "\"");
        assertThat(JsonColumn.RULES.read(stored).distances().cones()).isEqualTo(cones);
    }

    @ParameterizedTest
    @ValueSource(doubles = {0, -1.5, 100_001, Double.NaN, Double.POSITIVE_INFINITY})
    void aSquareIsLongerThanNothing_andNotEndless(double size) {
        refused(() -> boardSettings.updateDistances(gm, sessionId, new Distances(new SquareScale(size, "m"), null, null)),
                HttpStatus.BAD_REQUEST, "A square must be longer than 0 and at most 100000");
        refused(() -> maps.setScale(gm, sessionId, land, new MapScaleCommand(new SquareScale(size, "km"))),
                HttpStatus.BAD_REQUEST, "A square must be longer than 0 and at most 100000");
    }

    @Test
    void aUnitIsAShortWord() {
        assertThat(boardSettings.updateDistances(gm, sessionId, new Distances(new SquareScale(1.0, "x".repeat(12)),
                null, null)).settings().distances().square().unit()).hasSize(12);
        refused(() -> boardSettings.updateDistances(gm, sessionId,
                        new Distances(new SquareScale(1.0, "x".repeat(13)), null, null)),
                HttpStatus.BAD_REQUEST, "A unit may be at most 12 characters");
    }

    @Test
    void aMapIsAsLongAsTheCampaignsSquares_untilTheGmGivesItItsOwn_forEverybody() {
        assertThat(map(gm, town).scale()).isNull();

        BoardEvent event = maps.setScale(gm, sessionId, town, new MapScaleCommand(new SquareScale(1.0, "km")));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().scale()).isEqualTo(new SquareScale(1.0, "km"));
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).scale()).isEqualTo(new SquareScale(1.0, "km"));
        assertThat(map(gm, land).scale()).isNull();

        assertThat(maps.setScale(gm, sessionId, town, new MapScaleCommand(null)).map().scale()).isNull();
        maps.setScale(gm, sessionId, town, new MapScaleCommand(new SquareScale(2.0, "m")));
        assertThat(maps.setScale(gm, sessionId, town, null).map().scale()).isNull();
    }

    @Test
    void onlyTheGmSetsThem_andPlayersHearNothingOfAHiddenMap() {
        refused(() -> boardSettings.updateDistances(player, sessionId, Distances.DEFAULT), HttpStatus.FORBIDDEN,
                "Only the game master");
        refused(() -> maps.setScale(player, sessionId, town, new MapScaleCommand(new SquareScale(1.0, "km"))),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> maps.setScale(gm, sessionId, UUID.randomUUID(), new MapScaleCommand(null)),
                HttpStatus.NOT_FOUND, "Map not found");
        assertThat(filter.forPlayers(maps.setScale(gm, sessionId, land,
                new MapScaleCommand(new SquareScale(1.0, "km"))))).isNull();
    }
}
