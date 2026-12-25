package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SamplePictureDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SamplePictures;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * The sample pictures that come with the app: the map and the tokens a new game master starts with, listed next to
 * the image library, and copied into a campaign when used.
 */
@ApplicationTest
class SamplePicturesTests {

    @Autowired
    SamplePictures samples;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    StoredImageRepository images;
    @Autowired
    ImageDataRepository imageData;
    @Autowired
    ImageService imageService;

    @Test
    void listsTheMapAndTheTokens_byName_withTheirSize() {
        List<SamplePictureDto> list = samples.list();

        assertThat(list).extracting(SamplePictureDto::name).isSorted();
        assertThat(list).filteredOn(s -> s.type() == ImageType.BACKGROUND).extracting(SamplePictureDto::key)
                .containsExactly("river-crossing");
        assertThat(list).filteredOn(s -> s.type() == ImageType.TOKEN).hasSize(25)
                .extracting(SamplePictureDto::key).contains("dwarf-fighter", "goblin-chief", "horse-black", "wizard");
        SamplePictureDto river = list.stream().filter(s -> s.key().equals("river-crossing")).findFirst().orElseThrow();
        assertThat(river.name()).isEqualTo("River crossing");
        assertThat(river.contentType()).isEqualTo("image/webp");
        assertThat(river.width()).isEqualTo(1536);
        assertThat(river.height()).isEqualTo(1024);
    }

    /** The pictures are kept small, so that the jar and every campaign that uses them stay light. */
    @Test
    void areSmall() {
        for (SamplePictureDto sample : samples.list()) {
            byte[] data = samples.data(sample.key());
            int limit = sample.type() == ImageType.TOKEN ? 100_000 : 600_000;
            assertThat(data.length).as(sample.key()).isLessThan(limit);
            assertThat(ImageService.dimensions(data)).as(sample.key())
                    .containsExactly(sample.width(), sample.height());
        }
    }

    @Test
    void anUnknownOneIsNotFound() {
        refused(() -> samples.data("no-such-picture"), HttpStatus.NOT_FOUND, "No sample picture called");
        refused(() -> samples.data(null), HttpStatus.NOT_FOUND, "No sample picture called");
    }

    @Nested
    class UsingOneInACampaign {

        SessionInfo campaign;
        ParticipantPrincipal gm;
        ParticipantPrincipal player;

        @BeforeEach
        void setUp() {
            campaign = sessions.create(new CreateSessionRequest("Samples", "Morgan"), null);
            gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
            SessionInfo joined = members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), null).info();
            player = new ParticipantPrincipal(joined.participantId(), campaign.sessionId(), Role.PLAYER);
        }

        @Test
        void copiesItOnce_perUse_intoTheSamplesFolder() {
            UUID background = samples.copyToCampaign(gm, campaign.sessionId(), "river-crossing", ImageType.BACKGROUND);
            UUID again = samples.copyToCampaign(gm, campaign.sessionId(), "river-crossing", ImageType.BACKGROUND);
            UUID object = samples.copyToCampaign(gm, campaign.sessionId(), "river-crossing", ImageType.OBJECT);

            assertThat(again).isEqualTo(background);
            assertThat(object).isNotEqualTo(background);
            StoredImage copy = images.findById(background).orElseThrow();
            assertThat(copy.getSessionId()).isEqualTo(campaign.sessionId());
            assertThat(copy.getName()).isEqualTo("River crossing");
            assertThat(copy.getFolder()).isEqualTo("Samples");
            assertThat(copy.getType()).isEqualTo(ImageType.BACKGROUND);
            assertThat(copy.getContentType()).isEqualTo("image/webp");
            assertThat(imageData.bytesOfImage(background)).get()
                    .satisfies(bytes -> assertThat(bytes).isEqualTo(samples.data("river-crossing")));
        }

        /** A copy is the campaign's own picture: the GM may delete it once nothing shows it, unlike a floor texture. */
        @Test
        void theCopyIsAnOrdinaryPicture() {
            UUID token = samples.copyToCampaign(gm, campaign.sessionId(), "wizard", ImageType.TOKEN);

            assertThat(images.findById(token).orElseThrow().getBuiltin()).isNull();
            imageService.delete(campaign.sessionId(), token);

            assertThat(images.findById(token)).isEmpty();
        }

        @Test
        void letsAPlayerUseOneForATokenOnly() {
            UUID token = samples.copyToCampaign(player, campaign.sessionId(), "dwarf-fighter", ImageType.TOKEN);

            assertThat(images.findById(token).orElseThrow().getName()).isEqualTo("Dwarf fighter");
            refused(() -> samples.copyToCampaign(player, campaign.sessionId(), "river-crossing",
                    ImageType.BACKGROUND), HttpStatus.FORBIDDEN, "Players may only use sample pictures for tokens");
        }

        @Test
        void letsAPlayerTakeTheTokenSamplesOnly_notTheMapAsAToken() {
            refused(() -> samples.copyToCampaign(player, campaign.sessionId(), "river-crossing", ImageType.TOKEN),
                    HttpStatus.FORBIDDEN, "Players may only use the token samples");

            UUID gmCopy = samples.copyToCampaign(gm, campaign.sessionId(), "river-crossing", ImageType.TOKEN);
            assertThat(images.findById(gmCopy).orElseThrow().getType()).isEqualTo(ImageType.TOKEN); // a GM may
        }

        @Test
        void isOnlyForTheCampaignsOneIsIn() {
            SessionInfo other = sessions.create(new CreateSessionRequest("Other", "Robin"), null);

            refused(() -> samples.copyToCampaign(gm, other.sessionId(), "wizard", ImageType.TOKEN),
                    HttpStatus.FORBIDDEN, "Not a participant");
        }

        @Test
        void refusesAnUnknownOne() {
            refused(() -> samples.copyToCampaign(gm, campaign.sessionId(), "../secrets", ImageType.TOKEN),
                    HttpStatus.NOT_FOUND, "No sample picture called");
        }
    }
}
