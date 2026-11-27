package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.LibraryImageDto;
import se.eris.rrpg.remoterpg.dto.LibraryLabelDto;
import se.eris.rrpg.remoterpg.dto.LibraryPage;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.LibraryService;
import se.eris.rrpg.remoterpg.service.SessionService;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The image library (see AccessControl.md): uploading and labelling (who may is the web layer's check, see
 * AuthorizationTests), browsing by name and labels, and using an image in a campaign, which copies it there.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {"rrpg.library.max-upload=20KB", "rrpg.images.player-campaign-limit=25MB"})
class LibraryTests {

    @Autowired
    LibraryService library;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    StoredImageRepository images;

    /** A unique word, so each test finds only what it uploaded among everything else in the shared database. */
    private final String tag = "t" + UUID.randomUUID().toString().substring(0, 8);

    private static MockMultipartFile png(String filename, int width, int height) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), "png", out);
            return new MockMultipartFile("file", filename, "image/png", out.toByteArray());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private LibraryImageDto upload(String name, UUID... labels) {
        return library.upload(png(name + ".png", 4, 3), null, List.of(labels), null);
    }

    private LibraryLabelDto label(String name) {
        return library.createLabel(tag + " " + name);
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    @Nested
    class Uploading {

        @Test
        void namesThePictureAfterItsFile_unlessNamed_andMeasuresIt() {
            LibraryImageDto lion = library.upload(png(tag + " lion.png", 40, 30), null, List.of(), null);
            LibraryImageDto named = library.upload(png("x.png", 4, 3), "  Stone lion  ", List.of(), null);

            assertThat(lion.name()).isEqualTo(tag + " lion");
            assertThat(lion.contentType()).isEqualTo("image/png");
            assertThat(lion.width()).isEqualTo(40);
            assertThat(lion.height()).isEqualTo(30);
            assertThat(named.name()).isEqualTo("Stone lion");
        }

        @Test
        void takesOnlyPictures_ofUpToTheSizeLimit() {
            MockMultipartFile text = new MockMultipartFile("file", "a.png", "image/png", "not a picture".getBytes());
            // Over the 20 KB this test configures; the size is checked before the contents.
            MockMultipartFile big = new MockMultipartFile("file", "big.png", "image/png", new byte[30 * 1024]);

            assertThatThrownBy(() -> library.upload(text, null, List.of(), null))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
            assertThatThrownBy(() -> library.upload(big, null, List.of(), null))
                    .hasMessageContaining("up to");
        }

        @Test
        void refusesAPictureLargerThanTheServerDecodes() {
            MockMultipartFile vast = new MockMultipartFile("file", "vast.png", "image/png",
                    TestImages.pngOfSize(ImageService.MAX_SIDE + 1, ImageService.MAX_SIDE + 1));

            assertThatThrownBy(() -> library.upload(vast, null, List.of(), null))
                    .hasMessageContaining("at most " + ImageService.MAX_SIDE);
        }

        @Test
        void carriesTheLabelsGiven_andRejectsAnUnknownOne() {
            LibraryLabelDto statue = label("statue");

            assertThat(upload(tag + " lion", statue.id()).labels())
                    .extracting(LibraryImageDto.Label::name).containsExactly(statue.name());
            assertThatThrownBy(() -> upload(tag + " x", UUID.randomUUID()))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        @Test
        void renamesAndDeletes() {
            LibraryImageDto lion = upload(tag + " lion");

            assertThat(library.rename(lion.id(), tag + " big lion").name()).isEqualTo(tag + " big lion");
            library.delete(lion.id());
            assertThat(library.search(tag, List.of(), 0).images()).isEmpty();
        }
    }

    @Nested
    class Labels {

        @Test
        void haveNamesUniqueIgnoringCase() {
            label("Stone");

            assertThatThrownBy(() -> library.createLabel(tag + " stone"))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.CONFLICT));
            assertThatThrownBy(() -> library.createLabel("   "))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        }

        @Test
        void areAddedAndRemoved_andCounted() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto statue = label("statue");
            LibraryImageDto image = upload(tag + " lion statue", lion.id());

            assertThat(library.addLabel(image.id(), statue.id()).labels()).hasSize(2);
            assertThat(library.removeLabel(image.id(), lion.id()).labels())
                    .extracting(LibraryImageDto.Label::id).containsExactly(statue.id());
            assertThat(library.labels()).filteredOn(l -> l.id().equals(statue.id()))
                    .extracting(LibraryLabelDto::count).containsExactly(1L);
        }

        @Test
        void keepTheirImagesWhenRenamed_andLeaveThemWhenDeleted() {
            LibraryLabelDto lion = label("lion");
            LibraryImageDto image = upload(tag + " statue", lion.id());

            library.renameLabel(lion.id(), tag + " big cat");
            assertThat(library.search(tag, List.of(lion.id()), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.labels()).extracting(LibraryImageDto.Label::name)
                            .containsExactly(tag + " big cat"));

            library.deleteLabel(lion.id());
            assertThat(library.search(tag, List.of(), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.id()).isEqualTo(image.id()))
                    .satisfies(i -> assertThat(i.labels()).isEmpty());
        }

        @Test
        void thatNoPictureCarries_areDeletedTogether() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto unused = label("unused");
            LibraryLabelDto takenOff = label("taken off");
            LibraryImageDto image = upload(tag + " lion", lion.id(), takenOff.id());
            library.removeLabel(image.id(), takenOff.id());

            // Other tests' unused labels in the shared database go too, so only at least these two.
            assertThat(library.deleteUnusedLabels()).isGreaterThanOrEqualTo(2);

            assertThat(library.labels()).extracting(LibraryLabelDto::id)
                    .contains(lion.id())
                    .doesNotContain(unused.id(), takenOff.id());
            assertThat(library.search(tag, List.of(lion.id()), 0).images()).singleElement()
                    .satisfies(i -> assertThat(i.labels()).extracting(LibraryImageDto.Label::id)
                            .containsExactly(lion.id()));
        }
    }

    @Nested
    class Browsing {

        @Test
        void findsByName_ignoringCase_andByEveryChosenLabel() {
            LibraryLabelDto lion = label("lion");
            LibraryLabelDto statue = label("statue");
            LibraryLabelDto stone = label("stone");
            LibraryImageDto stoneLion = upload(tag + " Stone lion", lion.id(), statue.id(), stone.id());
            LibraryImageDto bronzeLion = upload(tag + " Bronze lion", lion.id(), statue.id());
            LibraryImageDto realLion = upload(tag + " Lion", lion.id());

            assertThat(ids(library.search("LION", List.of(lion.id()), 0)))
                    .containsExactlyInAnyOrder(stoneLion.id(), bronzeLion.id(), realLion.id());
            assertThat(ids(library.search(null, List.of(lion.id(), statue.id()), 0)))
                    .containsExactlyInAnyOrder(stoneLion.id(), bronzeLion.id());
            assertThat(ids(library.search("bronze", List.of(statue.id()), 0))).containsExactly(bronzeLion.id());
            assertThat(ids(library.search(tag, List.of(stone.id()), 0))).containsExactly(stoneLion.id());
        }

        @Test
        void takesPercentAndUnderscoreLiterally() {
            upload(tag + " 50% off");
            upload(tag + " 50x off");

            assertThat(library.search(tag + " 50%", List.of(), 0).images()).hasSize(1);
        }

        @Test
        void comesInPages_newestFirst() {
            IntStream.range(0, LibraryService.PAGE_SIZE + 1).forEach(i -> upload(tag + " tree " + i));

            LibraryPage first = library.search(tag, List.of(), 0);
            LibraryPage second = library.search(tag, List.of(), 1);

            assertThat(first.images()).hasSize(LibraryService.PAGE_SIZE);
            assertThat(first.more()).isTrue();
            assertThat(first.images().getFirst().name()).isEqualTo(tag + " tree " + LibraryService.PAGE_SIZE);
            assertThat(second.images()).hasSize(1);
            assertThat(second.more()).isFalse();
        }

        private static List<UUID> ids(LibraryPage page) {
            return page.images().stream().map(LibraryImageDto::id).toList();
        }
    }

    @Nested
    class UsingAnImageInACampaign {

        SessionInfo campaign;
        ParticipantPrincipal gm;
        ParticipantPrincipal player;
        LibraryImageDto lion;

        @BeforeEach
        void setUp() {
            campaign = sessions.create(new CreateSessionRequest("Library use", "Morgan"), null);
            gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
            SessionInfo joined = members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), null).info();
            player = new ParticipantPrincipal(joined.participantId(), campaign.sessionId(), Role.PLAYER);
            lion = upload(tag + " lion");
        }

        @Test
        void copiesItOnce_perUse() {
            UUID object = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.OBJECT);
            UUID again = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.OBJECT);
            UUID token = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.TOKEN);
            // A floor's is stored as a background is, but is a copy of its own.
            UUID floor = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.FLOOR);
            UUID background = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.BACKGROUND);
            assertThat(background).isNotEqualTo(floor);
            assertThat(library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.FLOOR)).isEqualTo(floor);

            assertThat(again).isEqualTo(object);
            assertThat(token).isNotEqualTo(object);
            StoredImage copy = images.findById(object).orElseThrow();
            assertThat(copy.getSessionId()).isEqualTo(campaign.sessionId());
            assertThat(copy.getName()).isEqualTo(lion.name());
            assertThat(copy.getFolder()).isEqualTo("Library");
            assertThat(copy.getType()).isEqualTo(ImageType.OBJECT);
            assertThat(copy.getLibraryImageId()).isEqualTo(lion.id());
        }

        @Test
        void letsAPlayerUseOneForATokenOnly() {
            assertThat(library.copyToCampaign(player, campaign.sessionId(), lion.id(), ImageType.TOKEN)).isNotNull();
            assertThatThrownBy(() -> library.copyToCampaign(player, campaign.sessionId(), lion.id(), ImageType.OBJECT))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        }

        @Test
        void isOnlyForTheCampaignsOneIsIn() {
            SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Robin"), null);

            assertThatThrownBy(() -> library.copyToCampaign(gm, other.sessionId(), lion.id(), ImageType.OBJECT))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        }

        @Test
        void keepsTheCopyWhenTheLibraryImageIsDeleted() {
            UUID copy = library.copyToCampaign(gm, campaign.sessionId(), lion.id(), ImageType.BACKGROUND);

            library.delete(lion.id());

            StoredImage kept = images.findById(copy).orElseThrow();
            assertThat(kept.getData()).isNotEmpty();
            assertThat(kept.getLibraryImageId()).isNull();
        }
    }
}
