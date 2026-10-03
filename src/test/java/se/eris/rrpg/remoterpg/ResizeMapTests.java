package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The GM chooses how large the board of a map is, independently of its picture. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class ResizeMapTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;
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
    void aMapStartsAtThirtyByTwentySquaresAndTheSizeIsInTheSnapshot() {
        assertThat(map(gm, town).worldWidth()).isEqualTo(2100);
        assertThat(map(gm, town).worldHeight()).isEqualTo(1400);
        assertThat(map(player, town).worldWidth()).isEqualTo(2100);
    }

    @Test
    void theGmResizesOneMapAndPlayersSeeIt() {
        BoardEvent event = maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2800, 1750));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().worldWidth()).isEqualTo(2800);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).worldWidth()).isEqualTo(2800);
        assertThat(map(player, town).worldHeight()).isEqualTo(1750);
        assertThat(map(gm, dungeon).worldWidth()).isEqualTo(2100); // other maps are not touched
    }

    @Test
    void onlyTheGmMayResize() {
        assertThatThrownBy(() -> maps.resizeMap(player, sessionId, town, new ResizeMapCommand(2800, 1750)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void theSizeIsLimited() {
        assertThatThrownBy(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(349, 1400)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2100, 14_001)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> maps.resizeMap(gm, sessionId, town, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(350, 14_000));
        assertThat(map(gm, town).worldWidth()).isEqualTo(350);
        assertThat(map(gm, town).worldHeight()).isEqualTo(14_000);
    }

    @Test
    void resizingStartsANewExplorationOnThatMap() {
        board.addToken(gm, sessionId, town,
                new AddTokenCommand(TokenType.PC, "Aria", null, 700, 700, "#ff0000", player.participantId(), null));
        maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
        assertThat(map(player, town).fog().cols() * map(player, town).fog().cellSize()).isGreaterThanOrEqualTo(2100);

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(4200, 2800));

        var fog = map(player, town).fog();
        assertThat(fog.cols() * fog.cellSize()).isGreaterThanOrEqualTo(4200);
        assertThat(fog.rows() * fog.cellSize()).isGreaterThanOrEqualTo(2800);
    }

    @Test
    void resizingToTheSameSizeChangesNothing() {
        BoardEvent event = maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2100, 1400));
        assertThat(event.map().worldWidth()).isEqualTo(2100);
    }

    @Test
    void resizingAHiddenMapIsNotSentToPlayers() {
        BoardEvent event = maps.resizeMap(gm, sessionId, dungeon, new ResizeMapCommand(2800, 1750));
        assertThat(filter.forPlayers(event).type()).isEqualTo(EventType.MAP_REMOVED);
    }
}
