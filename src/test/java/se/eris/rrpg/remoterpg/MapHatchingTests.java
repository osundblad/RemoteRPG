package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.HatchingColorCommand;
import se.eris.rrpg.remoterpg.dto.HatchingCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A map can be drawn with Dyson hatching in the rock outside its walls, in a color of the GM's or the walls' own, set
 * by the GM per map. Each browser draws the hatching from the walls and floors it has, which the players get only as
 * far as they have explored (see FogOfWarTests and FloorTests), so the settings themselves hide nothing.
 */
@ApplicationTest
class MapHatchingTests {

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
    void aMapIsDrawnWithoutHatchingUntilTheGmTurnsItOn_inTheWallsColors() {
        assertThat(map(gm, town).hatching()).isFalse();
        assertThat(map(player, town).hatching()).isFalse();
        assertThat(map(gm, town).hatchingColor()).isNull();
    }

    @Test
    void theGmTurnsItOnForOneMap_forEverybody_andOffAgain() {
        BoardEvent event = maps.setHatching(gm, sessionId, town, new HatchingCommand(true));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().hatching()).isTrue();
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(gm, town).hatching()).isTrue();
        assertThat(map(player, town).hatching()).isTrue();
        assertThat(map(gm, dungeon).hatching()).isFalse();

        assertThat(maps.setHatching(gm, sessionId, town, new HatchingCommand(false)).map().hatching()).isFalse();
        assertThat(map(player, town).hatching()).isFalse();
        // No command at all turns it off.
        maps.setHatching(gm, sessionId, town, new HatchingCommand(true));
        assertThat(maps.setHatching(gm, sessionId, town, null).map().hatching()).isFalse();
    }

    @Test
    void theGmPicksItsColor_forEverybody_orTheWallsColorsAgain() {
        BoardEvent event = maps.setHatchingColor(gm, sessionId, town, new HatchingColorCommand("#3A2F25"));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().hatchingColor()).isEqualTo("#3a2f25");
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).hatchingColor()).isEqualTo("#3a2f25");
        assertThat(map(gm, dungeon).hatchingColor()).isNull();

        assertThat(maps.setHatchingColor(gm, sessionId, town, new HatchingColorCommand(null)).map().hatchingColor())
                .isNull();
        assertThat(maps.setHatchingColor(gm, sessionId, town, null).map().hatchingColor()).isNull();
    }

    @Test
    void onlyTheGmMaySetIt_onAMapOfTheCampaign_inAColorThatIsOne() {
        refused(() -> maps.setHatching(player, sessionId, town, new HatchingCommand(true)),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> maps.setHatchingColor(player, sessionId, town, new HatchingColorCommand("#000000")),
                HttpStatus.FORBIDDEN, "Only the game master");
        refused(() -> maps.setHatching(gm, sessionId, UUID.randomUUID(), new HatchingCommand(true)),
                HttpStatus.NOT_FOUND, "Map not found");
        for (String bad : new String[]{"", "black", "#fff", "#00000080"}) {
            refused(() -> maps.setHatchingColor(gm, sessionId, town, new HatchingColorCommand(bad)),
                    HttpStatus.BAD_REQUEST, "Hatching color must be a hex value");
        }
        assertThat(map(gm, town).hatching()).isFalse();
        assertThat(map(gm, town).hatchingColor()).isNull();
    }

    @Test
    void playersHearNothingOfAHiddenMap() {
        assertThat(filter.forPlayers(maps.setHatching(gm, sessionId, dungeon, new HatchingCommand(true)))).isNull();
        assertThat(filter.forPlayers(
                maps.setHatchingColor(gm, sessionId, dungeon, new HatchingColorCommand("#000000")))).isNull();
    }
}
