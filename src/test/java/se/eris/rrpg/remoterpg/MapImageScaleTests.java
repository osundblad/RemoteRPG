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
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The picture of a map can be scaled relative to the grid, so it can be lined up with it. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class MapImageScaleTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    MapService maps;
    @Autowired
    ImageService images;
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
        SessionInfo p = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(p.participantId(), sessionId, Role.PLAYER);
        town = snapshots.snapshot(gm, sessionId).maps().get(0).id();
        dungeon = maps.addMap(gm, sessionId, new AddMapCommand("Dungeon")).map().id();
    }

    private MapBoardDto map(ParticipantPrincipal who, UUID mapId) {
        return snapshots.snapshot(who, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    @Test
    void thePictureIsAtItsNaturalSizeByDefault() {
        assertThat(map(gm, town).imageScale()).isEqualTo(1.0);
    }

    @Test
    void theGmScalesThePictureOfOneMapAndPlayersSeeIt() {
        BoardEvent event = maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(1.5));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(event.map().imageScale()).isEqualTo(1.5);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).imageScale()).isEqualTo(1.5);
        assertThat(map(gm, dungeon).imageScale()).isEqualTo(1.0);
    }

    @Test
    void theScaleIsRoundedToAHundredthOfAPercent() {
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(0.333333));
        assertThat(map(gm, town).imageScale()).isEqualTo(0.3333);
    }

    @Test
    void onlyTheGmMayScale() {
        assertThatThrownBy(() -> maps.setImageScale(player, sessionId, town, new ImageScaleCommand(2)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void theScaleIsLimited() {
        for (double bad : new double[]{0, 0.09, 4.01, -1, Double.NaN, Double.POSITIVE_INFINITY}) {
            assertThatThrownBy(() -> maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(bad)))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        }
        assertThatThrownBy(() -> maps.setImageScale(gm, sessionId, town, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(0.1));
        assertThat(map(gm, town).imageScale()).isEqualTo(0.1);
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(4));
        assertThat(map(gm, town).imageScale()).isEqualTo(4.0);
    }

    @Test
    void aNewPictureStartsAtItsNaturalSize() {
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(2.5));
        UUID image = TestImages.storeBackground(images, gm, sessionId);

        maps.setImage(gm, sessionId, town, image, 1000, 800);

        assertThat(map(gm, town).imageScale()).isEqualTo(1.0);
    }

    @Test
    void aHiddenMapsScaleIsNotSentToPlayers() {
        BoardEvent event = maps.setImageScale(gm, sessionId, dungeon, new ImageScaleCommand(2));
        assertThat(filter.forPlayers(event)).isNull(); // nothing, not even that it exists
    }

    @Test
    void thePictureIsAtTheTopLeftByDefaultAndTheGmCanMoveIt() {
        assertThat(map(gm, town).imageOffsetX()).isZero();
        assertThat(map(gm, town).imageOffsetY()).isZero();

        BoardEvent event = maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(35, -120));

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player, town).imageOffsetX()).isEqualTo(35);
        assertThat(map(player, town).imageOffsetY()).isEqualTo(-120);
        assertThat(map(gm, dungeon).imageOffsetX()).isZero();
    }

    @Test
    void onlyTheGmMayMoveThePictureAndItStaysWithinLimits() {
        assertThatThrownBy(() -> maps.setImageOffset(player, sessionId, town, new ImageOffsetCommand(1, 1)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(20_001, 0)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(0, -20_001)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        assertThatThrownBy(() -> maps.setImageOffset(gm, sessionId, town, null))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
        maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(-20_000, 20_000));
        assertThat(map(gm, town).imageOffsetX()).isEqualTo(-20_000);
    }

    @Test
    void aNewPictureStartsAtTheTopLeft() {
        maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(70, 140));
        UUID image = TestImages.storeBackground(images, gm, sessionId);

        maps.setImage(gm, sessionId, town, image, 1000, 800);

        assertThat(map(gm, town).imageOffsetX()).isZero();
        assertThat(map(gm, town).imageOffsetY()).isZero();
    }

    @Test
    void theGmRemovesThePictureAndTheBoardKeepsItsSize() {
        UUID image = TestImages.storeBackground(images, gm, sessionId);
        maps.setImage(gm, sessionId, town, image, 1000, 800);
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(2));
        maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(30, 40));

        BoardEvent event = maps.clearImage(gm, sessionId, town);

        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        MapBoardDto cleared = map(player, town);
        assertThat(cleared.mapImageId()).isNull();
        assertThat(cleared.imageScale()).isEqualTo(1.0);
        assertThat(cleared.imageOffsetX()).isZero();
        assertThat(cleared.imageOffsetY()).isZero();
        assertThat(cleared.worldWidth()).isEqualTo(1000);
        assertThat(cleared.worldHeight()).isEqualTo(800);
    }

    @Test
    void onlyTheGmMayRemoveThePicture() {
        assertThatThrownBy(() -> maps.clearImage(player, sessionId, town))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void aHiddenMapsMoveIsNotSentToPlayers() {
        BoardEvent event = maps.setImageOffset(gm, sessionId, dungeon, new ImageOffsetCommand(5, 5));
        assertThat(filter.forPlayers(event)).isNull(); // nothing, not even that it exists
    }
}
