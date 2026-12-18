package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * The GM fits a map's board to its picture as it is scaled and placed, so all of it shows: the board goes to the whole
 * squares around the picture, and the picture stays where it is.
 */
@ApplicationTest
class FitBoardToPictureTests {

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
    TokenCommands tokenCommands;
    @Autowired
    FogService fog;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID town;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Campaign", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        player = campaign.player();
        town = campaign.mapId();
    }

    private MapBoardDto map(ParticipantPrincipal who) {
        return board(snapshots, who, sessionId).maps().stream().filter(m -> m.id().equals(town)).findFirst()
                .orElseThrow();
    }

    /** Makes a picture {@code width} by {@code height} pixels the town's background; the board becomes its size. */
    private void picture(int width, int height) {
        byte[] bytes = TestImages.pngOfSize(width, height);
        UUID image = images.store(gm, sessionId, new MockMultipartFile("file", "map.png", "image/png", bytes),
                ImageType.BACKGROUND);
        maps.setImage(gm, sessionId, town, image, width, height);
    }

    private MapDto fit() {
        BoardEvent event = maps.fitBoardToPicture(gm, sessionId, town);
        assertThat(event.type()).isEqualTo(EventType.MAP_UPDATED);
        return event.map();
    }

    @Test
    void aScaledUpPictureGetsABoardAsLarge_andPlayersSeeIt() {
        picture(700, 700);
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(1.5));

        BoardEvent event = maps.fitBoardToPicture(gm, sessionId, town);

        assertThat(event.map().worldWidth()).isEqualTo(1050);
        assertThat(event.map().worldHeight()).isEqualTo(1050);
        assertThat(event.map().originX()).isZero();
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(map(player).worldWidth()).isEqualTo(1050);
        assertThat(map(gm).imageScale()).isEqualTo(1.5); // the picture is not touched
    }

    @Test
    void aScaledDownPictureGetsABoardAsSmall() {
        picture(1400, 700);
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(0.5));

        MapDto fitted = fit();

        assertThat(fitted.worldWidth()).isEqualTo(700);
        assertThat(fitted.worldHeight()).isEqualTo(350);
    }

    /** A picture that is not whole squares gets the whole squares just around it: all of it shows. */
    @Test
    void theEdgesAreRoundedOutwardToWholeSquares() {
        picture(1000, 600); // the board becomes 1000 by 600 pixels, 14.3 by 8.6 squares

        MapDto fitted = fit();

        assertThat(fitted.worldWidth()).isEqualTo(15 * 70);
        assertThat(fitted.worldHeight()).isEqualTo(9 * 70);
    }

    /** The board's corner goes to the square the picture starts in, so the picture and the grid stay where they are. */
    @Test
    void aPictureMovedUpAndLeftMovesTheBoardsCorner_byWholeSquares() {
        picture(700, 700);
        maps.setImageOffset(gm, sessionId, town, new ImageOffsetCommand(-100, 30));

        MapDto fitted = fit();

        assertThat(fitted.originX()).isEqualTo(-140); // from -100 to 600: squares -2 to 8
        assertThat(fitted.worldWidth()).isEqualTo(11 * 70);
        assertThat(fitted.originY()).isZero(); // from 30 to 730: squares 0 to 10
        assertThat(fitted.worldHeight()).isEqualTo(11 * 70);
        assertThat(map(gm).imageOffsetX()).isEqualTo(-100);
        assertThat(map(gm).imageOffsetY()).isEqualTo(30);
    }

    /** A lined-up picture a pixel or two past a square's edge gets no strip of board color. */
    @ParameterizedTest
    @CsvSource({"702, 700", "698, 700", "703, 770", "697, 700"})
    void anEdgeAtMostTwoPixelsPastASquaresIsTakenAsOnIt(int pictureWidth, int boardWidth) {
        picture(pictureWidth, 700);

        assertThat(fit().worldWidth()).isEqualTo(boardWidth);
    }

    @Test
    void aBoardThatFitsAlreadyStaysAsItIs() {
        picture(700, 700);

        MapDto fitted = fit();

        assertThat(fitted.worldWidth()).isEqualTo(700);
        assertThat(fitted.originX()).isZero();
    }

    @Test
    void shrinkingKeepsWhatThePcsExploredOnTheBoardThatIsLeft_andLeavesTokensWhereTheyAre() {
        picture(1400, 1400);
        UUID pc = tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.PC, "Aria", null, 315, 315, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.NPC, "Orc", null, 1225, 1225, "#00ff00", null, null));
        tokenCommands.setVision(gm, sessionId, town, Dtos.setVision(pc, 12));
        maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
        assertThat(fog.context(town).explored().at(315, 315)).isTrue();
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(0.5));

        MapDto fitted = fit();

        assertThat(fitted.worldWidth()).isEqualTo(700);
        FogContext after = fog.context(town);
        assertThat(after.explored().at(315, 315)).isTrue();
        assertThat(after.visible().at(315, 315)).isTrue();
        assertThat(map(gm).tokens()).extracting(t -> t.x()).containsExactlyInAnyOrder(315.0, 1225.0);
    }

    @Test
    void aPictureTooLargeForTheBoardIsRefused_namingTheSquaresItNeeds() {
        picture(7000, 700);
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(4));

        refused(() -> maps.fitBoardToPicture(gm, sessionId, town), HttpStatus.BAD_REQUEST,
                "The picture needs 400 by 40 squares; a board can be at most 200 by 200. Scale it down first.");
        assertThat(map(gm).worldWidth()).isEqualTo(7000);
    }

    @Test
    void aMapWithoutAPictureHasNothingToFit() {
        refused(() -> maps.fitBoardToPicture(gm, sessionId, town), HttpStatus.BAD_REQUEST, "The map has no picture");
    }

    @Test
    void aPictureWhoseSizeCannotBeReadIsRefused() {
        UUID image = TestImages.storeBackground(images, gm, sessionId); // a PNG signature and no header
        maps.setImage(gm, sessionId, town, image, 700, 700);

        refused(() -> maps.fitBoardToPicture(gm, sessionId, town), HttpStatus.BAD_REQUEST,
                "The size of the map's picture cannot be read");
    }

    @Test
    void onlyTheGmMayFitTheBoard() {
        picture(700, 700);

        refused(() -> maps.fitBoardToPicture(player, sessionId, town), HttpStatus.FORBIDDEN, "Only the game master");
    }
}
