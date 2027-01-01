package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.CampaignPictureDto;
import se.eris.rrpg.remoterpg.dto.CampaignPicturesDto;
import se.eris.rrpg.remoterpg.dto.CreatureDto;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.ImagesDeleted;
import se.eris.rrpg.remoterpg.dto.PictureUse;
import se.eris.rrpg.remoterpg.dto.PicturesSummary;
import se.eris.rrpg.remoterpg.dto.UpdateCreaturesRequest;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignCreatures;
import se.eris.rrpg.remoterpg.service.CampaignPicture;
import se.eris.rrpg.remoterpg.service.CampaignPictures;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.ImageReferences;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

/**
 * A campaign's Pictures page lists each picture with its width and height and everything of the campaign that shows
 * it, map by map; the Campaign page gets the same in numbers; and the pictures nothing shows can be deleted at once,
 * those something shows (by now) being kept.
 */
@ApplicationTest
class CampaignPicturesTests {

    /** A real 1 by 1 lossless WebP picture. */
    private static final String WEBP = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";

    @Autowired
    SessionService sessions;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ImageService images;
    @Autowired
    CampaignPictures pictures;
    @Autowired
    ImageReferences references;
    @Autowired
    ImageDataRepository imageData;
    @Autowired
    MapService maps;
    @Autowired
    GameMapRepository mapRepository;
    @Autowired
    TokenCommands tokens;
    @Autowired
    ObjectCommands objects;
    @Autowired
    FloorCommands floors;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    CampaignPicture campaignPicture;
    @Autowired
    CampaignCreatures creatures;

    UUID sessionId;
    ParticipantPrincipal gm;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Lost Mines");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
    }

    private UUID upload(String filename, byte[] data, ImageType type) {
        return images.store(gm, sessionId, new MockMultipartFile("file", filename, "image/png", data), type);
    }

    /** Distinct PNG bytes that are no picture whose size can be read. */
    private UUID upload(String name, ImageType type) {
        return upload(name + ".png", TestImages.pngBytes(name), type);
    }

    private CampaignPictureDto listed(CampaignPicturesDto all, UUID imageId) {
        return all.pictures().stream().filter(p -> p.id().equals(imageId)).findFirst().orElseThrow();
    }

    private void token(UUID map, String name, UUID imageId) {
        tokens.addToken(gm, sessionId, map, Dtos.addToken(TokenType.NPC, name, null, 70, 70, "#00ff00", null, imageId));
    }

    @Nested
    class Listing {

        @Test
        void eachPicture_hasItsWidthAndHeight_whenItsHeaderCanBeRead() throws IOException {
            UUID png = upload("hall.png", encode(300, 200, "png"), ImageType.BACKGROUND);
            UUID webp = upload("leaf.webp", Base64.getDecoder().decode(WEBP), ImageType.OBJECT);
            UUID jpeg = upload("door.jpg", withLongComments(encode(40, 30, "jpeg")), ImageType.TOKEN);
            UUID unreadable = images.store(gm, sessionId, TestImages.unmeasured("odd.jpg"), ImageType.TOKEN);

            CampaignPicturesDto all = pictures.pictures(sessionId);

            assertThat(all.campaignName()).isEqualTo("Lost Mines");
            assertThat(all.tokenPictureSize()).isEqualTo(256);
            assertThat(all.pictures()).extracting(CampaignPictureDto::id)
                    .containsExactly(unreadable, jpeg, webp, png); // newest first
            assertThat(listed(all, png)).extracting(CampaignPictureDto::width, CampaignPictureDto::height)
                    .containsExactly(300, 200);
            assertThat(listed(all, webp)).extracting(CampaignPictureDto::width, CampaignPictureDto::height)
                    .containsExactly(1, 1);
            assertThat(listed(all, jpeg)).extracting(CampaignPictureDto::width, CampaignPictureDto::height)
                    .containsExactly(40, 30);
            assertThat(listed(all, unreadable)).extracting(CampaignPictureDto::width, CampaignPictureDto::height)
                    .containsExactly(null, null);
            assertThat(listed(all, png).size()).isPositive();
        }

        @Test
        void eachPicture_saysWhatShowsIt_mapByMap_thenHandoutsCreaturesAndTheCampaign() {
            String firstMap = mapRepository.findById(mapId).orElseThrow().getName();
            UUID crypt = maps.addMap(gm, sessionId, new AddMapCommand("Crypt")).map().id(); // not shown to players
            UUID cave = upload("cave", ImageType.BACKGROUND);
            maps.setImage(gm, sessionId, mapId, cave, 700, 700);
            UUID goblin = upload("goblin", ImageType.TOKEN);
            token(crypt, "Goblin 1", goblin);
            token(mapId, "Goblin 2", goblin);
            token(crypt, "Goblin 3", goblin);
            UUID tree = upload("tree", ImageType.OBJECT);
            UUID treeId = objects.addObject(gm, sessionId, mapId,
                    new AddObjectCommand("Oak", tree, 140, 140, 1, 1, false, null, null)).object().id();
            objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(treeId, "Oak", tree, 1, 1, false,
                    true, false, false, null, null, null, null, tree, null, null));
            UUID planks = upload("planks", ImageType.FLOOR);
            floors.addFloor(gm, sessionId, crypt, new FloorCommand(UUID.randomUUID(), "Boards",
                    List.of(0.0, 0.0, 140.0, 0.0, 140.0, 140.0, 0.0, 140.0), planks, 16, 0, 0, 0, 0, 1));
            UUID letter = upload("letter", ImageType.HANDOUT);
            UUID handoutId = handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Letter"))
                    .handout().id();
            handouts.update(gm, sessionId, new UpdateHandoutCommand(handoutId, "Letter", "", "", letter, false, true,
                    List.of()));
            campaignPicture.update(gm, sessionId, letter);
            UUID ghostId = creatures.update(gm, sessionId, new UpdateCreaturesRequest(
                    List.of(new CreatureDto(null, "Ghost", "", null, null, "#ffffff", letter, null)), null))
                    .library().getFirst().id();
            UUID spare = upload("spare", ImageType.TOKEN);

            CampaignPicturesDto all = pictures.pictures(sessionId);

            assertThat(listed(all, cave).uses()).containsExactly(
                    new PictureUse(PictureUse.Kind.BACKGROUND, mapId, firstMap, mapId, firstMap, false));
            assertThat(listed(all, goblin).uses())
                    .extracting(PictureUse::kind, PictureUse::mapName, PictureUse::mapHidden)
                    .containsExactly(tuple(PictureUse.Kind.TOKEN, firstMap, false),
                            tuple(PictureUse.Kind.TOKEN, "Crypt", true), tuple(PictureUse.Kind.TOKEN, "Crypt", true));
            assertThat(listed(all, goblin).uses()).extracting(PictureUse::name)
                    .containsExactlyInAnyOrder("Goblin 1", "Goblin 2", "Goblin 3");
            assertThat(listed(all, tree).uses()).extracting(PictureUse::kind, PictureUse::id, PictureUse::name)
                    .containsExactly(tuple(PictureUse.Kind.OBJECT, treeId, "Oak"),
                            tuple(PictureUse.Kind.OVERHEAD, treeId, "Oak"));
            assertThat(listed(all, planks).uses()).extracting(PictureUse::kind, PictureUse::name, PictureUse::mapId)
                    .containsExactly(tuple(PictureUse.Kind.FLOOR, "Boards", crypt));
            assertThat(listed(all, letter).uses()).containsExactly(
                    new PictureUse(PictureUse.Kind.HANDOUT, handoutId, "Letter", null, null, false),
                    new PictureUse(PictureUse.Kind.CREATURE, ghostId, "Ghost", null, null, false),
                    new PictureUse(PictureUse.Kind.CAMPAIGN, null, null, null, null, false));
            assertThat(references.uses(sessionId, letter).message())
                    .isEqualTo("Used by 1 handout, 1 library creature and as the campaign's picture: change or delete"
                            + " them first");
            assertThat(listed(all, spare).uses()).isEmpty();
        }

        @Test
        void anObjectShowingAPictureTwice_isOneObjectUsingIt() {
            UUID tree = upload("tree", ImageType.OBJECT);
            UUID treeId = objects.addObject(gm, sessionId, mapId,
                    new AddObjectCommand("Oak", tree, 140, 140, 1, 1, false, null, null)).object().id();
            objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(treeId, "Oak", tree, 1, 1, false,
                    true, false, false, null, null, null, null, tree, null, null));

            ImageReferences.Uses uses = references.uses(sessionId, tree);

            assertThat(uses.objects()).isOne();
            assertThat(uses.message()).isEqualTo("Used by 1 object: change or delete it first");
        }
    }

    @Test
    void theSummary_countsThePictures_theUnusedButNotTheTexturesThatComeWithTheApp_andTheirBytesOnce() {
        UUID cave = upload("cave", ImageType.BACKGROUND);
        maps.setImage(gm, sessionId, mapId, cave, 700, 700);
        upload("goblin", ImageType.TOKEN);
        upload("orc", ImageType.TOKEN);
        upload("orc statue.png", TestImages.pngBytes("orc"), ImageType.OBJECT); // the same bytes, stored once
        images.storeBuiltin(gm, sessionId, TestImages.png("planks.png"), "planks@1");

        PicturesSummary summary = pictures.summary(sessionId);

        assertThat(summary.count()).isEqualTo(5);
        assertThat(summary.unused()).isEqualTo(3); // the goblin, the orc and its statue
        assertThat(summary.bytes()).isEqualTo(imageData.totalSizeBySessionId(sessionId));
        assertThat(summary.bytes()).isLessThan(pictures.pictures(sessionId).pictures().stream()
                .mapToLong(CampaignPictureDto::size).sum()); // the orc's bytes counted once
    }

    @Nested
    class DeletingUnused {

        @Test
        void deletesThoseNothingShows_withTheirBytes_andKeepsThoseShownAndTheAppsTextures() {
            UUID goblin = upload("goblin", ImageType.TOKEN);
            token(mapId, "Goblin", goblin);
            UUID orc = upload("orc", ImageType.TOKEN);
            UUID troll = upload("troll", ImageType.TOKEN);
            UUID planks = images.storeBuiltin(gm, sessionId, TestImages.png("planks.png"), "planks@1");
            long bytesBefore = imageData.totalSizeBySessionId(sessionId);

            ImagesDeleted result = images.deleteAllUnused(sessionId, List.of(goblin, orc, troll, planks, orc));

            assertThat(result.deleted()).containsExactly(orc, troll);
            assertThat(result.kept()).containsExactly(goblin, planks);
            assertThat(pictures.pictures(sessionId).pictures()).extracting(CampaignPictureDto::id)
                    .containsExactlyInAnyOrder(goblin, planks);
            assertThat(imageData.totalSizeBySessionId(sessionId)).isLessThan(bytesBefore);
        }

        @Test
        void bytesAnotherPictureShows_stay() {
            UUID orc = upload("orc", ImageType.TOKEN);
            UUID orcObject = upload("orc object.png", TestImages.pngBytes("orc"), ImageType.OBJECT);
            objects.addObject(gm, sessionId, mapId,
                    new AddObjectCommand("Statue", orcObject, 140, 140, 1, 1, false, null, null));
            long bytesBefore = imageData.totalSizeBySessionId(sessionId);

            assertThat(images.deleteAllUnused(sessionId, List.of(orc)).deleted()).containsExactly(orc);

            assertThat(imageData.totalSizeBySessionId(sessionId)).isEqualTo(bytesBefore);
        }

        @Test
        void aPictureTheCampaignDoesNotHave_countsAsDeleted_andAnotherCampaignKeepsIts() {
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other mines");
            UUID theirs = images.store(other.gm(), other.sessionId(), TestImages.png("orc.png"), ImageType.TOKEN);
            UUID gone = UUID.randomUUID();

            ImagesDeleted result = images.deleteAllUnused(sessionId, List.of(theirs, gone));

            assertThat(result.deleted()).containsExactly(theirs, gone);
            assertThat(result.kept()).isEmpty();
            assertThat(images.list(other.sessionId())).extracting(i -> i.id()).containsExactly(theirs);
        }
    }

    private static byte[] encode(int width, int height, String format) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), format, out);
        return out.toByteArray();
    }

    /**
     * The JPEG with two long comments after its start, which put its header (and its size) further in than the
     * start of its bytes that is read first, as a large preview or color profile does.
     */
    private static byte[] withLongComments(byte[] jpeg) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(jpeg, 0, 2); // FF D8: the start of the picture
        for (int i = 0; i < 2; i++) {
            int length = 40_000;
            out.write(0xff);
            out.write(0xfe); // a comment
            out.write((length + 2) >> 8);
            out.write((length + 2) & 0xff);
            out.writeBytes(new byte[length]);
        }
        out.write(jpeg, 2, jpeg.length - 2);
        return out.toByteArray();
    }
}
