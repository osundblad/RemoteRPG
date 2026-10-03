package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GridColorCommand;
import se.eris.rrpg.remoterpg.dto.GridCommand;
import se.eris.rrpg.remoterpg.dto.GridOpacityCommand;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The grid over a map can be switched off by the GM, per map. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class MapGridTests {

    @Autowired
    SessionService sessions;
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
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        SessionInfo p = sessions.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        town = sessions.snapshot(gm, sessionId).maps().get(0).id();
        dungeon = maps.addMap(gm, sessionId, new AddMapCommand("Dungeon")).map().id();
    }

    private MapBoardDto map(ParticipantPrincipal who, UUID mapId) {
        return sessions.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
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
        assertThatThrownBy(() -> maps.setGridVisible(player, sessionId, town, new GridCommand(false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void aHiddenMapsGridChangeIsNotSentToPlayers() {
        BoardEvent event = maps.setGridVisible(gm, sessionId, dungeon, new GridCommand(false));
        assertThat(filter.forPlayers(event).type()).isEqualTo(EventType.MAP_REMOVED);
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
        assertThatThrownBy(() -> maps.setGridColor(player, sessionId, town, new GridColorCommand("#000000")))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        for (String bad : new String[]{null, "", "red", "#fff", "#12345g", "#ff000080", "javascript:1"}) {
            assertThatThrownBy(() -> maps.setGridColor(gm, sessionId, town, new GridColorCommand(bad)))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        }
        assertThat(map(gm, town).gridColor()).isEqualTo("#ffffff");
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
        assertThatThrownBy(() -> maps.setGridOpacity(player, sessionId, town, new GridOpacityCommand(0.8)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        for (double bad : new double[]{0, 0.04, 1.01, -1, Double.NaN, Double.POSITIVE_INFINITY}) {
            assertThatThrownBy(() -> maps.setGridOpacity(gm, sessionId, town, new GridOpacityCommand(bad)))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        }
        assertThatThrownBy(() -> maps.setGridOpacity(gm, sessionId, town, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        maps.setGridOpacity(gm, sessionId, town, new GridOpacityCommand(0.05));
        assertThat(map(gm, town).gridOpacity()).isEqualTo(0.05);
        maps.setGridOpacity(gm, sessionId, town, new GridOpacityCommand(1));
        assertThat(map(gm, town).gridOpacity()).isEqualTo(1.0);
    }
}
