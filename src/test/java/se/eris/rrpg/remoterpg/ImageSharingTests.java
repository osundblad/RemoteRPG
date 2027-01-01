package se.eris.rrpg.remoterpg;

import com.sun.management.ThreadMXBean;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Synchronization;
import org.hibernate.Session;
import org.hibernate.engine.spi.EntityKey;
import org.hibernate.engine.spi.SharedSessionContractImplementor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.Ordered;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.BackgroundDesignDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.ImageDto;
import se.eris.rrpg.remoterpg.dto.ImageImportResult;
import se.eris.rrpg.remoterpg.dto.LibraryImageDto;
import se.eris.rrpg.remoterpg.dto.RemoveHandoutCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.repository.BackgroundDesignRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.HandoutRepository;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BackgroundDesignService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPicture;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;
import tools.jackson.databind.json.JsonMapper;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.management.ManagementFactory;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * A campaign keeps the same bytes once, however many of its pictures show them: an upload of bytes it has is the
 * picture it has (the same name and type) or another picture sharing them (another name or type); the bytes go with
 * the last picture that shows them; a picture is deleted only when nothing shows it; and pictures that are the same
 * picture more than once are merged into one, everything that showed them showing it.
 */
@ApplicationTest
class ImageSharingTests {

    private static final byte[] PNG = TestImages.pngOfSize(1, 1);

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ImageService images;
    @Autowired
    EntityManager entityManager;
    @Autowired
    TransactionTemplate transactions;
    @Autowired
    ImageDataRepository imageData;
    @Autowired
    StoredImageRepository pictures;
    @Autowired
    LibraryService library;
    @Autowired
    TokenCommands tokens;
    @Autowired
    TokenRepository tokenRepository;
    @Autowired
    ObjectCommands objects;
    @Autowired
    MapObjectRepository objectRepository;
    @Autowired
    FloorCommands floors;
    @Autowired
    MapFloorRepository floorRepository;
    @Autowired
    MapService maps;
    @Autowired
    GameMapRepository mapRepository;
    @Autowired
    CampaignPicture campaignPicture;
    @Autowired
    GameSessionRepository sessionRepository;
    @Autowired
    BackgroundDesignService designs;
    @Autowired
    BackgroundDesignRepository designRepository;
    @Autowired
    UndoService undo;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    PlayerFilter filter;
    @Autowired
    HandoutRepository handoutRepository;

    UUID sessionId;
    ParticipantPrincipal gm;
    UUID mapId;

    @BeforeEach
    void setUp() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Shared pictures");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        mapId = campaign.mapId();
    }

    /** A PNG's bytes, told apart from those of another {@code which}. */
    private static byte[] picture(int which) {
        return TestImages.pngOfNumber(which);
    }

    private UUID upload(String filename, byte[] data, ImageType type) {
        return images.store(gm, sessionId, new MockMultipartFile("file", filename, "image/png", data), type);
    }

    private ImageDto described(UUID imageId) {
        return images.list(sessionId).stream().filter(i -> i.id().equals(imageId)).findFirst().orElseThrow();
    }

    private UUID token(UUID imageId) {
        return tokens.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Goblin", null, 70, 70, "#00ff00", null, imageId)).token().id();
    }

    private UUID object(UUID imageId) {
        return objects.addObject(gm, sessionId, mapId,
                new AddObjectCommand("Chest", imageId, 140, 140, 1, 1, false, null, null)).object().id();
    }

    /** Gives the object its picture and one over the tokens. */
    private void setPictures(UUID objectId, UUID imageId, UUID overheadImageId) {
        objects.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(objectId, "Tree", imageId, 1, 1, false,
                true, false, false, null, null, null, null, overheadImageId, null, null));
    }

    /** A handout with the picture, deleted at once with the undo id {@code undoId}. */
    private UUID deletedHandout(UUID imageId, UUID undoId) {
        UUID handoutId = handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Letter")).handout().id();
        handouts.update(gm, sessionId, new UpdateHandoutCommand(handoutId, "Letter", "", "", imageId, false, true,
                List.of()));
        handouts.remove(gm, sessionId, new RemoveHandoutCommand(handoutId, undoId));
        return handoutId;
    }

    private UUID floor(UUID texture) {
        return floors.addFloor(gm, sessionId, mapId, new FloorCommand(UUID.randomUUID(), "Planks",
                List.of(0.0, 0.0, 140.0, 0.0, 140.0, 140.0, 0.0, 140.0), texture, 16, 0, 0, 0, 0, 1)).floor().id();
    }

    @Nested
    class Uploading {

        @Test
        void theSameBytesNameAndType_areThePictureTheCampaignHas() {
            UUID first = upload("goblin.png", picture(1), ImageType.TOKEN);

            assertThat(upload("goblin.png", picture(1), ImageType.TOKEN)).isEqualTo(first);
            assertThat(images.list(sessionId)).hasSize(1);
        }

        @Test
        void theSameBytesUnderAnotherNameOrAsAnotherType_areAnotherPictureSharingThem() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);
            UUID hobgoblin = upload("hobgoblin.png", picture(1), ImageType.TOKEN);
            UUID statue = upload("goblin.png", picture(1), ImageType.OBJECT);

            assertThat(List.of(goblin, hobgoblin, statue)).doesNotHaveDuplicates();
            assertThat(images.list(sessionId)).extracting(ImageDto::dataId).containsOnly(described(goblin).dataId());
            assertThat(images.list(sessionId)).extracting(ImageDto::size).containsOnly((long) picture(1).length);
            assertThat(imageData.totalSizeBySessionId(sessionId)).isEqualTo(picture(1).length);
            assertThat(images.bytes(gm, sessionId, hobgoblin)).isEqualTo(picture(1));
        }

        @Test
        void anotherCampaignKeepsItsOwn() {
            UUID ours = upload("goblin.png", picture(1), ImageType.TOKEN);
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other pictures");

            UUID theirs = images.store(other.gm(), other.sessionId(),
                    new MockMultipartFile("file", "goblin.png", "image/png", picture(1)), ImageType.TOKEN);

            assertThat(theirs).isNotEqualTo(ours);
            assertThat(images.list(other.sessionId())).singleElement().extracting(ImageDto::dataId)
                    .isNotEqualTo(described(ours).dataId());
        }

        /** A picture is looked up within the campaign asked through, the GM's and the admin page's ways alike. */
        @Test
        void anotherCampaignsPicture_isNotFoundThroughThisOne() {
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other pictures");
            UUID theirs = images.store(other.gm(), other.sessionId(),
                    new MockMultipartFile("file", "goblin.png", "image/png", picture(2)), ImageType.TOKEN);

            refused(() -> images.bytes(gm, sessionId, theirs), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> images.contentType(gm, sessionId, theirs), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> images.bytesForAdmin(sessionId, theirs), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> images.contentTypeForAdmin(sessionId, theirs), HttpStatus.NOT_FOUND, "Image not found");
            assertThat(images.bytes(other.gm(), other.sessionId(), theirs)).isEqualTo(picture(2));
        }

        @Test
        void aLibraryPictureTheCampaignHas_isThatPicture_knownAsTheLibrarys() throws IOException {
            byte[] lion = realPng();
            LibraryImageDto inLibrary = library.upload(
                    new MockMultipartFile("file", "lion.png", "image/png", lion), "Lion " + UUID.randomUUID(),
                    List.of(), null).image();
            UUID ours = upload(inLibrary.name() + ".png", lion, ImageType.OBJECT);

            UUID copy = library.copyToCampaign(gm, sessionId, inLibrary.id(), ImageType.OBJECT);

            assertThat(copy).isEqualTo(ours);
            assertThat(pictures.findById(ours)).get().satisfies(
                    picture -> assertThat(picture.getLibraryImageId()).isEqualTo(inLibrary.id()));
            assertThat(library.copyToCampaign(gm, sessionId, inLibrary.id(), ImageType.OBJECT)).isEqualTo(ours);
        }

        @Test
        void aZipOfPicturesTheCampaignHas_saysSoAndAddsNone() throws IOException {
            ImageImportResult first = images.importLibrary(sessionId, zip("Monsters/Goblin.png", picture(1)),
                    ImageType.TOKEN);
            ImageImportResult again = images.importLibrary(sessionId, zip("Elsewhere/Goblin.png", picture(1)),
                    ImageType.TOKEN);

            assertThat(first.images()).hasSize(1);
            assertThat(first.existing()).isZero();
            assertThat(again.images()).isEmpty();
            assertThat(again.existing()).isEqualTo(1);
            assertThat(again.skipped()).isZero();
            assertThat(images.list(sessionId)).hasSize(1);
        }

        /** There may be thousands of those, and each picture of an import is looked for. */
        @Test
        void thePicturesOfTheSameBytesUnderOtherNamesAreNotRead() throws IOException {
            for (int i = 0; i < 5; i++) {
                images.importLibrary(sessionId, zip("Goblin " + i + ".png", picture(1)), ImageType.TOKEN);
            }

            transactions.executeWithoutResult(_ -> {
                assertThat(images.importLibrary(sessionId, zipped("Orc.png", picture(1)), ImageType.TOKEN).images())
                        .hasSize(1);
                assertThat(entityManager.unwrap(Session.class).getStatistics().getEntityKeys())
                        .noneMatch(key -> StoredImage.class.getName().equals(((EntityKey) key).getEntityName()));
            });
            assertThat(images.list(sessionId)).hasSize(6);
        }

        private static ByteArrayInputStream zipped(String path, byte[] data) {
            try {
                return zip(path, data);
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
        }

        /** A real picture, of random pixels, so the library (which reads its size) takes it and no other is the same. */
        private static byte[] realPng() throws IOException {
            BufferedImage image = new BufferedImage(4, 3, BufferedImage.TYPE_INT_RGB);
            image.setRGB(0, 0, (int) (Math.random() * 0xFFFFFF));
            image.setRGB(1, 0, UUID.randomUUID().hashCode());
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        }

        private static ByteArrayInputStream zip(String path, byte[] data) throws IOException {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (ZipOutputStream zip = new ZipOutputStream(out)) {
                zip.putNextEntry(new ZipEntry(path));
                zip.write(data);
                zip.closeEntry();
            }
            return new ByteArrayInputStream(out.toByteArray());
        }
    }

    @Nested
    class Deleting {

        @Test
        void aPictureNothingShows_goesWithItsBytes() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);

            images.delete(sessionId, goblin);

            assertThat(images.list(sessionId)).isEmpty();
            assertThat(imageData.bytesOfImage(goblin)).isEmpty();
            assertThat(imageData.totalSizeBySessionId(sessionId)).isZero();
        }

        @Test
        void theBytesStayWhileAnotherPictureShowsThem() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);
            UUID hobgoblin = upload("hobgoblin.png", picture(1), ImageType.TOKEN);

            images.delete(sessionId, goblin);

            assertThat(images.bytes(gm, sessionId, hobgoblin)).isEqualTo(picture(1));
            assertThat(imageData.totalSizeBySessionId(sessionId)).isEqualTo(picture(1).length);

            images.delete(sessionId, hobgoblin);

            assertThat(imageData.totalSizeBySessionId(sessionId)).isZero();
        }

        @Test
        void isRefusedWhileAMapATokenAnObjectOrAFloorShowsIt_sayingWhat() {
            UUID cave = upload("cave.png", picture(1), ImageType.BACKGROUND);
            maps.setImage(gm, sessionId, mapId, cave, 700, 700);
            UUID goblin = upload("goblin.png", picture(2), ImageType.TOKEN);
            token(goblin);
            token(goblin);
            UUID chest = upload("chest.png", picture(3), ImageType.OBJECT);
            setPictures(object(null), null, chest);
            UUID planks = upload("planks.png", picture(4), ImageType.FLOOR);
            floor(planks);
            UUID both = upload("both.png", picture(5), ImageType.OBJECT);
            object(both);
            token(both);

            refused(() -> images.delete(sessionId, cave), HttpStatus.CONFLICT,
                    "Used by 1 map: change or delete it first");
            refused(() -> images.delete(sessionId, goblin), HttpStatus.CONFLICT,
                    "Used by 2 tokens: change or delete them first");
            refused(() -> images.delete(sessionId, chest), HttpStatus.CONFLICT,
                    "Used by 1 object: change or delete it first");
            refused(() -> images.delete(sessionId, planks), HttpStatus.CONFLICT,
                    "Used by 1 floor: change or delete it first");
            refused(() -> images.delete(sessionId, both), HttpStatus.CONFLICT,
                    "Used by 1 token and 1 object: change or delete them first");
            assertThat(images.list(sessionId)).hasSize(5);
        }

        @Test
        void isRefusedForTheCampaignsPicture() {
            UUID portrait = upload("portrait.png", picture(1), ImageType.TOKEN);
            campaignPicture.update(gm, sessionId, portrait);

            refused(() -> images.delete(sessionId, portrait), HttpStatus.CONFLICT,
                    "Used as the campaign's picture: choose another first");

            token(portrait);
            refused(() -> images.delete(sessionId, portrait), HttpStatus.CONFLICT,
                    "Used by 1 token and as the campaign's picture: change or delete them first");
        }

        @Test
        void isRefusedForATextureThatComesWithTheApp_andForAPictureOfAnotherCampaign() {
            UUID planks = images.storeBuiltin(gm, sessionId, TestImages.png("planks.png"), "planks@1");
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other pictures");

            refused(() -> images.delete(sessionId, planks), HttpStatus.BAD_REQUEST,
                    "The textures that come with the app cannot be deleted");
            refused(() -> images.delete(other.sessionId(), planks), HttpStatus.NOT_FOUND, "Image not found");
            assertThat(images.list(sessionId)).hasSize(1);
        }

        @Test
        void aBackgroundDesignThatMadeIt_noLongerKnowsItsPicture() {
            UUID made = upload("made.png", picture(1), ImageType.BACKGROUND);
            designs.save(gm, sessionId, mapId,
                    new BackgroundDesignDto(made, JsonMapper.builder().build().readTree("{\"version\": 1}")));

            images.delete(sessionId, made);

            assertThat(designRepository.findById(mapId)).get()
                    .satisfies(design -> assertThat(design.getImageId()).isNull());
        }

        @Test
        void aTokenDeletedLately_comesBackWithoutIt() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);
            UUID tokenId = token(goblin);
            UUID undoId = UUID.randomUUID();
            tokens.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(tokenId, undoId));

            images.delete(sessionId, goblin);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(tokenRepository.findById(tokenId)).get()
                    .satisfies(token -> assertThat(token.getImageId()).isNull());
        }

        @Test
        void aHandoutDeletedLately_comesBackWithoutIt() {
            UUID letter = upload("letter.png", picture(1), ImageType.HANDOUT);
            UUID undoId = UUID.randomUUID();
            UUID handoutId = deletedHandout(letter, undoId);

            images.delete(sessionId, letter);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(handoutRepository.findById(handoutId)).get()
                    .satisfies(handout -> assertThat(handout.getImageId()).isNull());
        }

        @Test
        void deletingTheCampaign_deletesItsBytes_andNoOtherCampaigns() {
            upload("goblin.png", picture(1), ImageType.TOKEN);
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other pictures");
            images.store(other.gm(), other.sessionId(),
                    new MockMultipartFile("file", "goblin.png", "image/png", picture(1)), ImageType.TOKEN);

            sessions.deleteCampaign(sessionId);

            assertThat(imageData.totalSizeBySessionId(sessionId)).isZero();
            assertThat(imageData.totalSizeBySessionId(other.sessionId())).isEqualTo(picture(1).length);
        }
    }

    @Nested
    class MergingDuplicates {

        /** A picture of the campaign that is {@code of} again: the same bytes uploaded under another name, then renamed. */
        private UUID duplicateOf(UUID of, String filename, byte[] data, ImageType type) {
            UUID duplicate = upload("copy of " + filename, data, type);
            images.rename(sessionId, duplicate, described(of).name());
            return duplicate;
        }

        @Test
        void everythingThatShowedADuplicate_showsThePictureKept_theOldest() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);
            UUID goblinAgain = duplicateOf(goblin, "goblin.png", picture(1), ImageType.TOKEN);
            UUID cave = upload("cave.png", picture(2), ImageType.BACKGROUND);
            UUID caveAgain = duplicateOf(cave, "cave.png", picture(2), ImageType.BACKGROUND);
            UUID planks = upload("planks.png", picture(3), ImageType.FLOOR);
            UUID planksAgain = duplicateOf(planks, "planks.png", picture(3), ImageType.FLOOR);
            UUID tokenId = token(goblinAgain);
            UUID objectId = object(goblinAgain);
            setPictures(objectId, goblinAgain, goblinAgain);
            UUID floorId = floor(planksAgain);
            maps.setImage(gm, sessionId, mapId, caveAgain, 700, 700);
            designs.save(gm, sessionId, mapId,
                    new BackgroundDesignDto(caveAgain, JsonMapper.builder().build().readTree("{\"version\": 1}")));
            campaignPicture.update(gm, sessionId, goblinAgain);

            ImageService.MergedImages merged = images.mergeDuplicates(sessionId);

            assertThat(merged.merged()).isEqualTo(3);
            assertThat(images.list(sessionId)).extracting(ImageDto::id).containsExactlyInAnyOrder(goblin, cave, planks);
            assertThat(tokenRepository.findById(tokenId)).get().extracting(t -> t.getImageId()).isEqualTo(goblin);
            assertThat(objectRepository.findById(objectId)).get().satisfies(object -> {
                assertThat(object.getImageId()).isEqualTo(goblin);
                assertThat(object.getOverheadImageId()).isEqualTo(goblin);
            });
            assertThat(floorRepository.findById(floorId)).get().extracting(f -> f.getImageId()).isEqualTo(planks);
            assertThat(mapRepository.findById(mapId)).get().extracting(m -> m.getMapImageId()).isEqualTo(cave);
            assertThat(designRepository.findById(mapId)).get().extracting(d -> d.getImageId()).isEqualTo(cave);
            assertThat(sessionRepository.findById(sessionId)).get()
                    .extracting(s -> s.getRules().campaignImageId()).isEqualTo(goblin);
            // An open board gets each thing as it is now, and the settings with the campaign's picture
            assertThat(merged.events()).extracting(BoardEvent::type).containsExactlyInAnyOrder(
                    EventType.SETTINGS_CHANGED, EventType.MAP_UPDATED, EventType.TOKEN_UPDATED,
                    EventType.OBJECT_UPDATED, EventType.FLOOR_UPDATED);
            assertThat(merged.events()).filteredOn(e -> e.type() != EventType.SETTINGS_CHANGED)
                    .extracting(BoardEvent::mapId).containsOnly(mapId);
            assertThat(told(merged, EventType.MAP_UPDATED).map().mapImageId()).isEqualTo(cave);
            assertThat(told(merged, EventType.TOKEN_UPDATED).token().imageId()).isEqualTo(goblin);
            assertThat(told(merged, EventType.OBJECT_UPDATED).object().imageId()).isEqualTo(goblin);
            assertThat(told(merged, EventType.OBJECT_UPDATED).object().overheadImageId()).isEqualTo(goblin);
            assertThat(told(merged, EventType.FLOOR_UPDATED).floor().imageId()).isEqualTo(planks);
            assertThat(images.bytes(gm, sessionId, goblin)).isEqualTo(picture(1));
        }

        private static BoardEvent told(ImageService.MergedImages merged, EventType type) {
            return merged.events().stream().filter(e -> e.type() == type).findFirst().orElseThrow();
        }

        @Test
        void thePlayersAreToldOfWhatTheySee_andNothingOfWhatIsHidden() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);
            UUID goblinAgain = duplicateOf(goblin, "goblin.png", picture(1), ImageType.TOKEN);
            UUID seen = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                    "#00ff00", null, goblinAgain)).token().id();
            UUID unseen = tokens.addToken(gm, sessionId, mapId, Dtos.addToken(TokenType.NPC, "Lurker", null, 105, 105,
                    "#ff0000", null, goblinAgain)).token().id();
            UUID hiddenObject = object(goblinAgain);
            UUID hiddenMap = maps.addMap(gm, sessionId, null).mapId();
            maps.setImage(gm, sessionId, hiddenMap, goblinAgain, 700, 700);
            tokens.addToken(gm, sessionId, hiddenMap, Dtos.addToken(TokenType.PC, "Scout", null, 35, 35,
                    "#ff0000", null, goblinAgain));
            maps.setRevealed(gm, sessionId, mapId, new RevealMapCommand(true));

            ImageService.MergedImages merged = images.mergeDuplicates(sessionId);

            assertThat(merged.events()).filteredOn(e -> e.type() == EventType.TOKEN_UPDATED).hasSize(3)
                    .extracting(e -> e.token().id()).contains(seen, unseen);
            assertThat(told(merged, EventType.OBJECT_UPDATED).object().id()).isEqualTo(hiddenObject);
            assertThat(merged.events().stream().map(filter::forPlayers).filter(Objects::nonNull)).singleElement()
                    .satisfies(event -> {
                        assertThat(event.token().id()).isEqualTo(seen);
                        assertThat(event.token().imageId()).isEqualTo(goblin);
                    });
        }

        @Test
        void picturesUnderOtherNamesOrOfOtherTypes_stayApart() {
            upload("goblin.png", picture(1), ImageType.TOKEN);
            upload("hobgoblin.png", picture(1), ImageType.TOKEN);
            upload("goblin.png", picture(1), ImageType.OBJECT);

            assertThat(images.mergeDuplicates(sessionId).merged()).isZero();
            assertThat(images.list(sessionId)).hasSize(3);
        }

        @Test
        void aTokenDeletedLately_comesBackWithThePictureKept() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);
            UUID goblinAgain = duplicateOf(goblin, "goblin.png", picture(1), ImageType.TOKEN);
            UUID tokenId = token(goblinAgain);
            UUID undoId = UUID.randomUUID();
            tokens.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(tokenId, undoId));

            images.mergeDuplicates(sessionId);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(tokenRepository.findById(tokenId)).get().extracting(t -> t.getImageId()).isEqualTo(goblin);
        }

        @Test
        void aHandoutDeletedLately_comesBackWithThePictureKept() {
            UUID letter = upload("letter.png", picture(1), ImageType.HANDOUT);
            UUID letterAgain = duplicateOf(letter, "letter.png", picture(1), ImageType.HANDOUT);
            UUID undoId = UUID.randomUUID();
            UUID handoutId = deletedHandout(letterAgain, undoId);

            images.mergeDuplicates(sessionId);
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(handoutRepository.findById(handoutId)).get().extracting(h -> h.getImageId())
                    .isEqualTo(letter);
        }
    }

    /** A picture with a smaller file of it in its place, and the way back. */
    @Nested
    class MakingSmaller {

        private static byte[] png(int width, int height, int bytes) {
            return TestImages.pngWithData(width, height, new byte[bytes]);
        }

        private ImageService.MadeSmaller makeSmaller(UUID imageId, byte[] data) {
            return images.makeSmaller(sessionId, imageId, new MockMultipartFile("file", "x.png", "image/png", data));
        }

        private UUID shownBy(UUID tokenId) {
            return tokenRepository.findById(tokenId).orElseThrow().getImageId();
        }

        @Test
        void whatShowedThePictureShowsTheSmallerOne_andTheOriginalStaysUnused() {
            UUID goblin = upload("goblin.png", png(400, 300, 900), ImageType.TOKEN);
            transactions.executeWithoutResult(_ -> {
                StoredImage picture = pictures.findById(goblin).orElseThrow();
                picture.setFolder("Monsters");
            });
            UUID tokenId = token(goblin);

            ImageService.MadeSmaller made = makeSmaller(goblin, png(200, 150, 90));

            assertThat(made.originalId()).isEqualTo(goblin);
            assertThat(described(made.imageId())).satisfies(small -> {
                assertThat(small.name()).isEqualTo("goblin");
                assertThat(small.folder()).isEqualTo("Monsters");
                assertThat(small.type()).isEqualTo(ImageType.TOKEN);
            });
            assertThat(described(goblin).name()).isEqualTo("goblin (original)");
            assertThat(shownBy(tokenId)).isEqualTo(made.imageId());
            assertThat(made.events()).singleElement().satisfies(event -> {
                assertThat(event.type()).isEqualTo(EventType.TOKEN_UPDATED);
                assertThat(event.token().imageId()).isEqualTo(made.imageId());
            });
            assertThat(images.deleteAllUnused(sessionId, List.of(goblin)).deleted()).containsExactly(goblin);
        }

        @Test
        void theOriginalIsPutBack_andTheSmallerOneGoes() {
            UUID goblin = upload("goblin.png", png(400, 300, 900), ImageType.TOKEN);
            UUID tokenId = token(goblin);
            UUID small = makeSmaller(goblin, png(200, 150, 90)).imageId();

            List<BoardEvent> told = images.putOriginalBack(sessionId, goblin, small);

            assertThat(told).singleElement().extracting(e -> e.token().imageId()).isEqualTo(goblin);
            assertThat(shownBy(tokenId)).isEqualTo(goblin);
            assertThat(images.list(sessionId)).singleElement().satisfies(left -> {
                assertThat(left.id()).isEqualTo(goblin);
                assertThat(left.name()).isEqualTo("goblin");
            });
            assertThat(imageData.totalSizeBySessionId(sessionId)).isEqualTo(png(400, 300, 900).length);
            refused(() -> images.putOriginalBack(sessionId, goblin, small), HttpStatus.NOT_FOUND, "no longer there");
        }

        @Test
        void twoOtherPicturesAreNoPairToPutBack() {
            UUID goblin = upload("goblin.png", picture(1), ImageType.TOKEN);
            UUID orc = upload("orc.png", picture(2), ImageType.TOKEN);

            refused(() -> images.putOriginalBack(sessionId, goblin, orc), HttpStatus.CONFLICT, "changed since");
            assertThat(images.list(sessionId)).hasSize(2);
        }

        @Test
        void aPictureUnderAMap_orOfAnotherKindThanATokens_keepsItsPixels() {
            UUID chest = upload("chest.png", png(400, 300, 900), ImageType.OBJECT);
            UUID cave = upload("cave.png", png(400, 300, 901), ImageType.TOKEN);
            maps.setImage(gm, sessionId, mapId, cave, 400, 300);

            for (UUID picture : List.of(chest, cave)) {
                refused(() -> makeSmaller(picture, png(200, 150, 90)), HttpStatus.BAD_REQUEST, "as many pixels");
            }
            assertThat(mapRepository.findById(mapId)).get().extracting(m -> m.getMapImageId()).isEqualTo(cave);
            UUID light = makeSmaller(cave, png(400, 300, 90)).imageId();
            assertThat(mapRepository.findById(mapId)).get().extracting(m -> m.getMapImageId()).isEqualTo(light);
        }

        /** A handout may be read, and an object drawn larger than a token. */
        @Test
        void aTokensPictureThatSomethingElseShowsToo_keepsItsPixels() {
            UUID letter = upload("letter.png", png(400, 300, 900), ImageType.TOKEN);
            token(letter);
            campaignPicture.update(gm, sessionId, letter);

            refused(() -> makeSmaller(letter, png(200, 150, 90)), HttpStatus.BAD_REQUEST, "as many pixels");
        }

        /** Nothing shows the original any more, so nothing but its type says that it is the GMs'. */
        @Test
        void theOriginalOfAHiddenMapsPictureStaysHidden_alsoOneStoredForTokens() {
            ParticipantPrincipal player = new TestCampaign(sessionId, gm, null, mapId,
                    sessionRepository.findById(sessionId).orElseThrow().getJoinCode()).join(members, "Ann");
            UUID cave = upload("cave.png", png(400, 300, 900), ImageType.TOKEN);
            UUID hidden = maps.addMap(gm, sessionId, null).mapId();
            maps.setImage(gm, sessionId, hidden, cave, 400, 300);
            token(cave);
            refused(() -> images.bytes(player, sessionId, cave), HttpStatus.NOT_FOUND, "Image not found");

            UUID small = makeSmaller(cave, png(400, 300, 90)).imageId();

            refused(() -> images.bytes(player, sessionId, cave), HttpStatus.NOT_FOUND, "Image not found");
            refused(() -> images.bytes(player, sessionId, small), HttpStatus.NOT_FOUND, "Image not found");
            images.putOriginalBack(sessionId, cave, small);
            assertThat(described(cave).type()).isEqualTo(ImageType.TOKEN);
        }

        /** The smaller file may be one the campaign has: an upload of the same picture was made smaller too. */
        @Test
        void aPictureTheCampaignHasOfTheSameBytesIsLeftAlone_alsoWhenTheOriginalIsPutBack() {
            UUID earlier = upload("goblin.png", png(200, 150, 90), ImageType.TOKEN);
            UUID earlierToken = token(earlier);
            UUID goblin = upload("goblin.png", png(400, 300, 900), ImageType.TOKEN);
            token(goblin);

            UUID small = makeSmaller(goblin, png(200, 150, 90)).imageId();

            assertThat(small).isNotEqualTo(earlier);
            images.putOriginalBack(sessionId, goblin, small);
            assertThat(shownBy(earlierToken)).isEqualTo(earlier);
            assertThat(images.bytes(gm, sessionId, earlier)).isEqualTo(png(200, 150, 90));
        }

        /** As two GMs, or two tabs, ask for it. */
        @Test
        void theOriginalIsNotMadeSmallerOnceMore() {
            UUID goblin = upload("goblin.png", png(400, 300, 900), ImageType.TOKEN);
            token(goblin);
            makeSmaller(goblin, png(200, 150, 90));

            refused(() -> makeSmaller(goblin, png(200, 150, 90)), HttpStatus.CONFLICT, "already");
            assertThat(images.list(sessionId)).hasSize(2);
        }

        /** A tiny file costs the server no more than it is, however large the picture. */
        @Test
        void theOriginalIsNotReadWhole() {
            UUID cave = upload("cave.png", png(400, 300, 20_000_000), ImageType.BACKGROUND);
            byte[] tiny = png(4, 3, 9);
            ThreadMXBean threads = (ThreadMXBean) ManagementFactory.getThreadMXBean();
            long before = threads.getCurrentThreadAllocatedBytes();

            refused(() -> makeSmaller(cave, tiny), HttpStatus.BAD_REQUEST, "as many pixels");

            assertThat(threads.getCurrentThreadAllocatedBytes() - before).isLessThan(10_000_000);
        }

        /** Its size is told only after much else, as a large color profile. */
        @Test
        void aPictureWhoseSizeIsNotInItsStartIsReadAPieceFurther() {
            byte[] late = TestImages.pngWithDataAfter(400, 300, 300_000);
            UUID cave = upload("cave.png", late, ImageType.BACKGROUND);

            assertThat(described(makeSmaller(cave, png(400, 300, 90)).imageId()).name()).isEqualTo("cave");
        }

        @Test
        void aMovingPictureIsNotPutInAStillOnesPlace() {
            UUID goblin = upload("goblin.png", png(40, 30, 9_000), ImageType.TOKEN);

            refused(() -> makeSmaller(goblin, TestImages.gifOfSize(40, 30)), HttpStatus.BAD_REQUEST, "moves");
        }

        /** So long a name, ending as an original's, is that of its own original. */
        @Test
        void aPictureIsNotItsOwnOriginal_norASmallerOneThatOfALarger() {
            String name = "g".repeat(89) + " (original)";
            UUID large = upload(name + ".png", png(400, 300, 900), ImageType.TOKEN);
            UUID small = upload(name + ".png", png(400, 300, 90), ImageType.TOKEN);
            UUID tokenId = token(large);

            refused(() -> images.putOriginalBack(sessionId, large, large), HttpStatus.CONFLICT, "changed since");
            refused(() -> images.putOriginalBack(sessionId, small, large), HttpStatus.CONFLICT, "changed since");

            assertThat(shownBy(tokenId)).isEqualTo(large);
            assertThat(images.list(sessionId)).hasSize(2);
        }

        /** What undo brings back was lined up with the picture, or may be read, as what is there. */
        @Test
        void aPictureThatUndoBringsBackOnAMapOrAHandout_keepsItsPixels() {
            UUID cave = upload("cave.png", png(400, 300, 900), ImageType.TOKEN);
            maps.setImage(gm, sessionId, mapId, cave, 400, 300);
            maps.setImage(gm, sessionId, mapId, upload("new.png", png(400, 300, 903), ImageType.BACKGROUND), 400, 300,
                    UUID.randomUUID());
            UUID letter = upload("letter.png", png(400, 300, 901), ImageType.TOKEN);
            deletedHandout(letter, UUID.randomUUID());
            UUID goblin = upload("goblin.png", png(400, 300, 902), ImageType.TOKEN);
            tokens.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(token(goblin), UUID.randomUUID()));

            for (UUID picture : List.of(cave, letter)) {
                refused(() -> makeSmaller(picture, png(200, 150, 90)), HttpStatus.CONFLICT, "Undo could still");
            }
            assertThat(described(makeSmaller(goblin, png(200, 150, 90)).imageId()).name()).isEqualTo("goblin");
        }

        /**
         * The database has the original's type a moment before memory has the map's picture: a player who asks just
         * then, as both are changed, is refused as before and after.
         */
        @Test
        void theOriginalOfAHiddenMapsPictureStaysHidden_alsoWhileThePicturesChangePlaces() {
            ParticipantPrincipal player = new TestCampaign(sessionId, gm, null, mapId,
                    sessionRepository.findById(sessionId).orElseThrow().getJoinCode()).join(members, "Ann");
            UUID cave = upload("cave.png", png(400, 300, 900), ImageType.OBJECT);
            maps.setImage(gm, sessionId, maps.addMap(gm, sessionId, null).mapId(), cave, 400, 300);
            List<Boolean> loaded = new ArrayList<>();
            Runnable ask = asking(player, cave, loaded);
            ask.run(); // also so that its type is known

            UUID small = transactions.execute(_ -> {
                askAsThisCommits(ask);
                return makeSmaller(cave, png(400, 300, 90)).imageId();
            });
            // Not asked between, which would have its type known: it is read as the way back commits
            transactions.executeWithoutResult(_ -> {
                askAsThisCommits(ask);
                images.putOriginalBack(sessionId, cave, small);
            });
            ask.run();

            assertThat(loaded).hasSize(6).containsOnly(false);
        }

        /** The other one of the two is the picture that goes: memory has the map on the original before that is known. */
        @Test
        void theSmallerPictureOfAHiddenMapStaysHidden_alsoWhileItIsTakenBack() {
            ParticipantPrincipal player = new TestCampaign(sessionId, gm, null, mapId,
                    sessionRepository.findById(sessionId).orElseThrow().getJoinCode()).join(members, "Ann");
            UUID cave = upload("cave.png", png(400, 300, 900), ImageType.OBJECT);
            maps.setImage(gm, sessionId, maps.addMap(gm, sessionId, null).mapId(), cave, 400, 300);
            UUID small = makeSmaller(cave, png(400, 300, 90)).imageId();
            List<Boolean> loaded = new ArrayList<>();
            Runnable ask = asking(player, small, loaded);
            images.contentType(gm, sessionId, small); // so that it is known
            ask.run();

            transactions.executeWithoutResult(_ -> {
                askAsThisCommits(ask);
                images.putOriginalBack(sessionId, cave, small);
            });
            ask.run();

            assertThat(loaded).hasSize(4).containsOnly(false);
        }

        @Test
        void theDuplicateOfAHiddenMapsPictureStaysHidden_alsoWhileItIsMerged() {
            ParticipantPrincipal player = new TestCampaign(sessionId, gm, null, mapId,
                    sessionRepository.findById(sessionId).orElseThrow().getJoinCode()).join(members, "Ann");
            UUID cave = upload("cave.png", png(400, 300, 900), ImageType.OBJECT);
            UUID again = upload("again.png", png(400, 300, 900), ImageType.OBJECT);
            images.rename(sessionId, again, described(cave).name());
            maps.setImage(gm, sessionId, maps.addMap(gm, sessionId, null).mapId(), again, 400, 300);
            List<Boolean> loaded = new ArrayList<>();
            Runnable ask = asking(player, again, loaded);
            images.contentType(gm, sessionId, again); // so that it is known
            ask.run();

            transactions.executeWithoutResult(_ -> {
                askAsThisCommits(ask);
                assertThat(images.mergeDuplicates(sessionId).merged()).isEqualTo(1);
            });
            ask.run();

            assertThat(loaded).hasSize(4).containsOnly(false);
        }

        /** Until memory has the smaller one in its place, the players see it as before. */
        @Test
        void aPictureThePlayersSeeIsTheirsUntilAnotherHasItsPlace() {
            ParticipantPrincipal player = new TestCampaign(sessionId, gm, null, mapId,
                    sessionRepository.findById(sessionId).orElseThrow().getJoinCode()).join(members, "Ann");
            UUID face = upload("face.png", png(400, 300, 900), ImageType.TOKEN);
            tokens.addToken(gm, sessionId, mapId,
                    Dtos.addToken(TokenType.PC, "Hero", "", 10, 10, "#0000ff", null, face));
            List<Boolean> loaded = new ArrayList<>();
            Runnable ask = asking(player, face, loaded);

            transactions.executeWithoutResult(status -> {
                makeSmaller(face, png(400, 300, 90));
                ask.run();
                status.setRollbackOnly();
            });
            ask.run();
            UUID small = transactions.execute(_ -> {
                UUID id = makeSmaller(face, png(400, 300, 90)).imageId();
                ask.run();
                return id;
            });
            asking(player, small, loaded).run();

            assertThat(loaded).hasSize(4).containsOnly(true);
        }

        /** Has the player load the picture, in a thread of its own as a request is, and notes whether they got it. */
        private Runnable asking(ParticipantPrincipal player, UUID imageId, List<Boolean> loaded) {
            return () -> loaded.add(CompletableFuture.supplyAsync(() -> {
                try {
                    return !images.contentType(player, sessionId, imageId).isEmpty();
                } catch (ResponseStatusException e) {
                    return false;
                }
            }).join());
        }

        /** Runs it when the database has committed, and again when memory has the new state too. */
        private void askAsThisCommits(Runnable ask) {
            entityManager.unwrap(SharedSessionContractImplementor.class).getTransactionCoordinator()
                    .getLocalSynchronizations().registerSynchronization(new Synchronization() {
                @Override
                public void beforeCompletion() {
                    // nothing to do
                }

                @Override
                public void afterCompletion(int status) {
                    ask.run();
                }
            });
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public int getOrder() {
                    return Ordered.HIGHEST_PRECEDENCE + 1;
                }

                @Override
                public void afterCommit() {
                    ask.run();
                }
            });
        }

        /** A name alone makes no pair. */
        @Test
        void picturesOfOtherShapesAreNoPair() {
            UUID goblin = upload("goblin.png", png(200, 200, 90), ImageType.TOKEN);
            UUID other = upload("goblin (original).png", png(400, 300, 900), ImageType.TOKEN);

            refused(() -> images.putOriginalBack(sessionId, other, goblin), HttpStatus.CONFLICT, "changed since");
            refused(() -> makeSmaller(other, png(200, 200, 90)), HttpStatus.CONFLICT, "already");
            token(other);
            refused(() -> makeSmaller(other, png(200, 200, 90)), HttpStatus.BAD_REQUEST, "shape");
            assertThat(images.list(sessionId)).hasSize(2);
        }

        /** The map was lined up with the smaller one. */
        @Test
        void aSmallerPictureAMapHasSinceIsNotTakenBack() {
            UUID goblin = upload("goblin.png", png(400, 300, 900), ImageType.TOKEN);
            token(goblin);
            UUID small = makeSmaller(goblin, png(200, 150, 90)).imageId();
            maps.setImage(gm, sessionId, mapId, small, 200, 150);

            refused(() -> images.putOriginalBack(sessionId, goblin, small), HttpStatus.CONFLICT, "since");
            assertThat(mapRepository.findById(mapId)).get().extracting(m -> m.getMapImageId()).isEqualTo(small);
        }

        /** A phone's photo may lie on its side and say so, and is upright once it is written anew. */
        @Test
        void aPhotoThatWasTurnedMayComeUpright() {
            UUID photo = upload("photo.png", png(400, 300, 900), ImageType.HANDOUT);

            assertThat(described(makeSmaller(photo, png(300, 400, 90)).imageId()).name()).isEqualTo("photo");
        }

        @Test
        void whatIsNoSmallerPictureOfItIsRefused() {
            UUID goblin = upload("goblin.png", png(40, 30, 90), ImageType.TOKEN);

            refused(() -> makeSmaller(goblin, png(40, 30, 900)), HttpStatus.BAD_REQUEST, "no smaller");
            refused(() -> makeSmaller(goblin, png(80, 30, 9)), HttpStatus.BAD_REQUEST, "as many pixels");
            refused(() -> makeSmaller(goblin, new byte[]{1, 2}), HttpStatus.BAD_REQUEST, "Only PNG");
            refused(() -> makeSmaller(UUID.randomUUID(), png(4, 3, 9)), HttpStatus.NOT_FOUND, "Image not found");
            assertThat(described(goblin).name()).isEqualTo("goblin");
        }

        @Test
        void aTextureOfTheAppsStaysAsItIs() {
            UUID planks = images.storeBuiltin(gm, sessionId,
                    new MockMultipartFile("file", "planks.png", "image/png", png(40, 30, 90)), "planks@1");

            refused(() -> makeSmaller(planks, png(40, 30, 9)), HttpStatus.BAD_REQUEST, "come with the app");
        }

        @Test
        void aLongNameIsCutForTheOriginal_whichIsStillFound() {
            UUID goblin = upload("g".repeat(100) + ".png", png(400, 300, 900), ImageType.TOKEN);

            UUID small = makeSmaller(goblin, png(200, 150, 90)).imageId();

            assertThat(described(goblin).name()).hasSize(100).endsWith("g (original)");
            images.putOriginalBack(sessionId, goblin, small);
            assertThat(described(goblin).name()).isEqualTo("g".repeat(100));
        }
    }
}
