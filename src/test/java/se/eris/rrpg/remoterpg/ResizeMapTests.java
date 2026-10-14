package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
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
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The GM grows the board of a map by whole squares on any side, independently of its picture. */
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
    @Autowired
    FogService fog;
    @Autowired
    ImageService images;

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
    void theGmGrowsOneMapToTheRightAndDownAndPlayersSeeIt() {
        BoardEvent event = maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, 10, 5));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().worldWidth()).isEqualTo(2800);
        assertThat(event.map().originX()).isZero();
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).worldWidth()).isEqualTo(2800);
        assertThat(map(player, town).worldHeight()).isEqualTo(1750);
        assertThat(map(gm, dungeon).worldWidth()).isEqualTo(2100); // other maps are not touched
    }

    @Test
    void growingUpAndLeftMovesTheCornerAndLeavesTheContentWhereItIs() {
        board.addToken(gm, sessionId, town,
                new AddTokenCommand(TokenType.NPC, "Orc", null, 105, 105, "#00ff00", null, null));

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2, 3, 1, 0));

        MapBoardDto grown = map(gm, town);
        assertThat(grown.originX()).isEqualTo(-140);
        assertThat(grown.originY()).isEqualTo(-210);
        assertThat(grown.worldWidth()).isEqualTo(2100 + 3 * 70);
        assertThat(grown.worldHeight()).isEqualTo(1400 + 3 * 70);
        assertThat(grown.tokens().get(0).x()).isEqualTo(105);
        assertThat(grown.tokens().get(0).y()).isEqualTo(105);
    }

    @Test
    void onlyTheGmMayResize() {
        assertThatThrownBy(() -> maps.resizeMap(player, sessionId, town, new ResizeMapCommand(0, 0, 1, 1)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void theBoardOnlyGrowsAndUpToTwoHundredSquares() {
        assertThatThrownBy(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(-1, 0, 0, 0)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 90, 0, 91)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> maps.resizeMap(gm, sessionId, town, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(100, 90, 70, 90));
        assertThat(map(gm, town).worldWidth()).isEqualTo(14_000);
        assertThat(map(gm, town).worldHeight()).isEqualTo(14_000);
    }

    @Test
    void growingKeepsWhatThePcsHaveExploredAndRevealsNothingNew() {
        UUID pc = board.addToken(gm, sessionId, town,
                new AddTokenCommand(TokenType.PC, "Aria", null, 700, 700, "#ff0000", player.participantId(), null))
                .token().id();
        board.setVision(gm, sessionId, town, new SetVisionCommand(pc, 6));
        maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
        FogContext before = fog.context(town);
        assertThat(before.explored().at(700, 700)).isTrue();
        int exploredCells = before.explored().cardinality();

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(3, 2, 3, 2));

        var dto = map(player, town).fog();
        assertThat(dto.originX()).isEqualTo(-210);
        assertThat(dto.originY()).isEqualTo(-140);
        assertThat(dto.cols() * dto.cellSize()).isGreaterThanOrEqualTo(2100 + 6 * 70);
        FogContext after = fog.context(town);
        assertThat(after.explored().at(700, 700)).isTrue();
        assertThat(after.visible().at(700, 700)).isTrue();
        assertThat(after.explored().at(-100, -100)).isFalse();
        assertThat(after.explored().cardinality()).isEqualTo(exploredCells);
    }

    @Test
    void growingByNothingChangesNothing() {
        BoardEvent event = maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, 0, 0));
        assertThat(event.map().worldWidth()).isEqualTo(2100);
        assertThat(event.map().originX()).isZero();
    }

    @Test
    void anewPictureMakesTheBoardThePictureAgain() {
        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(2, 2, 0, 0));
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0};
        UUID image = images.store(gm, sessionId, new MockMultipartFile("file", "m.png", "image/png", png),
                ImageType.BACKGROUND);

        maps.setImage(gm, sessionId, town, image, 1400, 700);

        assertThat(map(gm, town).originX()).isZero();
        assertThat(map(gm, town).originY()).isZero();
    }

    @Test
    void resizingAHiddenMapIsNotSentToPlayers() {
        BoardEvent event = maps.resizeMap(gm, sessionId, dungeon, new ResizeMapCommand(0, 0, 10, 5));
        assertThat(filter.forPlayers(event).type()).isEqualTo(EventType.MAP_REMOVED);
    }
}
