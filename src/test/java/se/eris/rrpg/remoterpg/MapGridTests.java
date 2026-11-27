package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.DefaultVisionCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.BackgroundColorCommand;
import se.eris.rrpg.remoterpg.dto.GridColorCommand;
import se.eris.rrpg.remoterpg.dto.GridCommand;
import se.eris.rrpg.remoterpg.dto.GridOpacityCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** The grid over a map can be switched off by the GM, per map. */
@ApplicationTest
class MapGridTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID town;
    UUID dungeon;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Campaign", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        town = campaign.mapId();
        player = campaign.player();
        dungeon = maps.addMap(gm, sessionId, new AddMapCommand("Dungeon")).map().id();
    }

    private MapBoardDto map(ParticipantPrincipal who, UUID mapId) {
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void theGridIsShownByDefault() {
        assertThat(map(gm, town).showGrid()).isTrue();
        assertThat(map(gm, dungeon).showGrid()).isTrue();
    }

    @Test
    void theGmHidesTheGridOfOneMapForEverybody() {
        BoardEvent event = maps.setGridVisible(gm, sessionId, town, new GridCommand(false));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().showGrid()).isFalse();
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).showGrid()).isFalse();
        assertThat(map(gm, dungeon).showGrid()).isTrue();

        maps.setGridVisible(gm, sessionId, town, new GridCommand(true));
        assertThat(map(player, town).showGrid()).isTrue();
    }

    @Test
    void onlyTheGmMayChangeIt() {
        refused(() -> maps.setGridVisible(player, sessionId, town, new GridCommand(false)),
                HttpStatus.FORBIDDEN, "Only the game master");
    }

    @Test
    void aHiddenMapsGridChangeIsNotSentToPlayers() {
        BoardEvent event = maps.setGridVisible(gm, sessionId, dungeon, new GridCommand(false));
        assertThat(filter.forPlayers(event)).isNull(); // nothing, not even that it exists
    }

    @Test
    void theGridColorIsWhiteByDefaultAndTheGmCanChangeIt() {
        assertThat(map(gm, town).gridColor()).isEqualTo("#ffffff");

        BoardEvent event = maps.setGridColor(gm, sessionId, town, new GridColorCommand("#FF8800"));

        assertThat(event.map().gridColor()).isEqualTo("#ff8800");
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).gridColor()).isEqualTo("#ff8800");
        assertThat(map(gm, dungeon).gridColor()).isEqualTo("#ffffff");
    }

    @Test
    void onlyTheGmMayChangeTheGridColorAndItMustBeAHexColor() {
        refused(() -> maps.setGridColor(player, sessionId, town, new GridColorCommand("#000000")),
                HttpStatus.FORBIDDEN, "Only the game master");
        for (String bad : new String[]{null, "", "red", "#fff", "#12345g", "#ff000080", "javascript:1"}) {
            refused(() -> maps.setGridColor(gm, sessionId, town, new GridColorCommand(bad)),
                    HttpStatus.BAD_REQUEST, "hex value");
        }
        assertThat(map(gm, town).gridColor()).isEqualTo("#ffffff");
    }

    @Test
    void theBackgroundColorIsDarkGreyByDefaultAndOnlyTheGmMayChangeIt() {
        assertThat(map(gm, town).backgroundColor()).isEqualTo("#2b2d36");

        BoardEvent event = maps.setBackgroundColor(gm, sessionId, town, new BackgroundColorCommand("#3A5F0B"));

        assertThat(event.map().backgroundColor()).isEqualTo("#3a5f0b");
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).backgroundColor()).isEqualTo("#3a5f0b");
        assertThat(map(gm, dungeon).backgroundColor()).isEqualTo("#2b2d36");

        refused(() -> maps.setBackgroundColor(player, sessionId, town, new BackgroundColorCommand("#000000")),
                HttpStatus.FORBIDDEN, "Only the game master");
        for (String bad : new String[]{null, "red", "#fff", "#ff000080"}) {
            refused(() -> maps.setBackgroundColor(gm, sessionId, town, new BackgroundColorCommand(bad)),
                    HttpStatus.BAD_REQUEST, "hex value");
        }
        assertThat(map(gm, town).backgroundColor()).isEqualTo("#3a5f0b");
    }

    @Test
    void theDefaultVisionIsSixSquaresAndOnlyTheGmMayChangeIt() {
        assertThat(map(gm, town).defaultVisionRadius()).isEqualTo(6);

        BoardEvent event = maps.setDefaultVision(gm, sessionId, town, new DefaultVisionCommand(2));

        assertThat(event.map().defaultVisionRadius()).isEqualTo(2);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).defaultVisionRadius()).isEqualTo(2);
        assertThat(map(gm, dungeon).defaultVisionRadius()).isEqualTo(6);

        refused(() -> maps.setDefaultVision(player, sessionId, town, new DefaultVisionCommand(4)),
                HttpStatus.FORBIDDEN, "Only the game master");
        for (int bad : new int[]{0, -1, 31}) {
            refused(() -> maps.setDefaultVision(gm, sessionId, town, new DefaultVisionCommand(bad)),
                    HttpStatus.BAD_REQUEST, "between 1 and 30 squares");
        }
        refused(() -> maps.setDefaultVision(gm, sessionId, town, null), HttpStatus.BAD_REQUEST, "Vision is required");
        assertThat(map(gm, town).defaultVisionRadius()).isEqualTo(2);
    }

    @Test
    void theGridIsHalfOpaqueByDefaultAndTheGmCanChangeIt() {
        assertThat(map(gm, town).gridOpacity()).isEqualTo(0.5);

        BoardEvent event = maps.setGridOpacity(gm, sessionId, town, new GridOpacityCommand(0.234));

        assertThat(event.map().gridOpacity()).isEqualTo(0.23);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).gridOpacity()).isEqualTo(0.23);
        assertThat(map(gm, dungeon).gridOpacity()).isEqualTo(0.5);
    }

    @Test
    void onlyTheGmMayChangeTheGridOpacityAndItIsLimited() {
        refused(() -> maps.setGridOpacity(player, sessionId, town, new GridOpacityCommand(0.8)),
                HttpStatus.FORBIDDEN, "Only the game master");
        for (double bad : new double[]{0, 0.04, 1.01, -1, Double.NaN, Double.POSITIVE_INFINITY}) {
            refused(() -> maps.setGridOpacity(gm, sessionId, town, new GridOpacityCommand(bad)),
                    HttpStatus.BAD_REQUEST, "grid opacity");
        }
        refused(() -> maps.setGridOpacity(gm, sessionId, town, null), HttpStatus.BAD_REQUEST, "grid opacity");
        maps.setGridOpacity(gm, sessionId, town, new GridOpacityCommand(0.05));
        assertThat(map(gm, town).gridOpacity()).isEqualTo(0.05);
        maps.setGridOpacity(gm, sessionId, town, new GridOpacityCommand(1));
        assertThat(map(gm, town).gridOpacity()).isEqualTo(1.0);
    }
}
