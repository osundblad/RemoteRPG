package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * A board grown so large that its fog gets coarser cells, by Set size or by fitting it to a scaled-up picture, keeps
 * what the PCs see and have explored and shows the players nothing more.
 */
@ApplicationTest
class BoardGrowthFogTests {

    /** The picture and the board before growing: 50 squares, fog cells of 14 px. */
    private static final int SIDE = 3500;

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
        UUID image = images.store(gm, sessionId, new MockMultipartFile("file", "map.png", "image/png",
                TestImages.pngOfSize(SIDE, SIDE)), ImageType.BACKGROUND);
        maps.setImage(gm, sessionId, town, image, SIDE, SIDE);
        UUID pc = tokenCommands.addToken(gm, sessionId, town,
                Dtos.addToken(TokenType.PC, "Aria", null, 1015, 1015, "#ff0000", player.participantId(), null))
                .token().id();
        tokenCommands.setVision(gm, sessionId, town, Dtos.setVision(pc, 12)); // 840 px
        npcsAroundTheEdgeOfSight();
        maps.updateFogSettings(gm, sessionId, town, new FogSettings(true, false));
    }

    @Test
    void growingWithSetSizeShowsPlayersNothingTheirPcsHaveNotSeen() {
        FogContext before = fog.context(town);
        long npcs = npcsPlayersSee();

        maps.resizeMap(gm, sessionId, town, new ResizeMapCommand(0, 0, 150, 150));

        assertNothingMoreIsShown(before, npcs);
    }

    @Test
    void fittingTheBoardToAScaledUpPictureShowsPlayersNothingTheirPcsHaveNotSeen() {
        FogContext before = fog.context(town);
        long npcs = npcsPlayersSee();
        maps.setImageScale(gm, sessionId, town, new ImageScaleCommand(4));

        maps.fitBoardToPicture(gm, sessionId, town);

        assertThat(map().worldWidth()).isEqualTo(4 * SIDE);
        assertNothingMoreIsShown(before, npcs);
    }

    private void assertNothingMoreIsShown(FogContext before, long npcs) {
        FogContext after = fog.context(town);
        assertThat(after.visible().cell()).isGreaterThan(before.visible().cell());
        assertThat(after.visible().at(1015, 1015)).isTrue();
        assertThat(after.explored().at(1015, 1015)).isTrue();
        List<String> newlyVisible = new ArrayList<>();
        List<String> newlyExplored = new ArrayList<>();
        for (int y = 0; y < SIDE; y += 2) {
            for (int x = 0; x < SIDE; x += 2) {
                if (after.visible().at(x, y) && !before.visible().at(x, y)) {
                    newlyVisible.add(x + "," + y);
                }
                if (after.explored().at(x, y) && !before.explored().at(x, y)) {
                    newlyExplored.add(x + "," + y);
                }
            }
        }
        assertThat(newlyVisible).isEmpty();
        assertThat(newlyExplored).isEmpty();
        assertThat(npcsPlayersSee()).isPositive().isLessThanOrEqualTo(npcs);
    }

    /** Revealed NPCs on every square whose middle is just inside or just past the PC's sight. */
    private void npcsAroundTheEdgeOfSight() {
        for (int row = 0; row < SIDE / 70; row++) {
            for (int col = 0; col < SIDE / 70; col++) {
                double x = col * 70 + 35;
                double y = row * 70 + 35;
                double distance = Math.hypot(x - 1015, y - 1015);
                if (distance > 800 && distance < 920) {
                    UUID orc = tokenCommands.addToken(gm, sessionId, town,
                            Dtos.addToken(TokenType.NPC, "Orc", null, x, y, "#00ff00", null, null)).token().id();
                    tokenCommands.setTokenRevealed(gm, sessionId, town, new RevealTokenCommand(orc, true));
                }
            }
        }
    }

    private MapBoardDto map() {
        return board(snapshots, player, sessionId).maps().stream().filter(m -> m.id().equals(town)).findFirst()
                .orElseThrow();
    }

    private long npcsPlayersSee() {
        return map().tokens().stream().filter(t -> t.type() == TokenType.NPC).count();
    }
}
