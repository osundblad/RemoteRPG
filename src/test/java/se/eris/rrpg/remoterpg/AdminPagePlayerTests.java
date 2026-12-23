package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.DeleteImagesRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RenameImageRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.web.AdminSessionController;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;


/**
 * The admin endpoints of campaigns without the sign-in gate (see AccessControl.md), where anyone may create a campaign: a
 * campaign's game master manages it; its players, and the game masters of other campaigns, manage nothing of it.
 */
@ApplicationTest
class AdminPagePlayerTests {

    @Autowired
    AdminSessionController admin;
    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    ImageService imageService;

    SessionInfo campaign;
    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID image;

    @BeforeEach
    void setUp() {
        campaign = sessions.create(new CreateSessionRequest("Players' campaign", "GM"), null);
        gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(campaign.joinCode(), "Pat", null), null).info();
        player = new ParticipantPrincipal(joined.participantId(), campaign.sessionId(), Role.PLAYER);
        image = TestImages.store(imageService, campaign.sessionId(), campaign.participantId(), "cave",
                ImageType.BACKGROUND);
    }

    @Test
    void aPlayerManagesNothingOfTheirCampaign() {
        UUID id = campaign.sessionId();
        MockHttpServletRequest browser = new MockHttpServletRequest();

        refused(() -> admin.images(id, player, Principals.find(player)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.renameImage(id, image, new RenameImageRequest("Mine now"), player,
                Principals.find(player)), HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.imageData(id, image, null, player, Principals.find(player)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.importImages(id, new MockMultipartFile("file", new byte[0]), ImageType.TOKEN, player,
                Principals.find(player)), HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.deleteImage(id, image, player, Principals.find(player)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.mergeDuplicateImages(id, player, Principals.find(player)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.pictures(id, player, Principals.find(player)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.picturesSummary(id, player, Principals.find(player)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.deleteUnusedImages(id, new DeleteImagesRequest(List.of(image)), player,
                Principals.find(player)), HttpStatus.FORBIDDEN, "Only an admin may manage");
        assertThat(admin.images(id, gm, Principals.find(gm))).hasSize(1);
        refused(() -> admin.enter(id, player, Principals.find(player), browser),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or a superadmin");
        refused(() -> admin.export(id, player, Principals.find(player), browser, new MockHttpServletResponse()),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or a superadmin");
        refused(() -> admin.delete(id, player, browser), HttpStatus.FORBIDDEN, "Only the campaign's owner or an admin");
        assertThat(campaigns.existsById(id)).isTrue();
    }

    @Test
    void theGameMasterOfAnotherCampaignManagesNothingOfIt() {
        SessionInfo theirs = sessions.create(new CreateSessionRequest("Someone else's", "Mallory"), null);
        var otherGm = new ParticipantPrincipal(theirs.participantId(), theirs.sessionId(), Role.GM);
        UUID id = campaign.sessionId();
        MockHttpServletRequest browser = new MockHttpServletRequest();

        assertThat(admin.list(otherGm, Principals.find(otherGm), browser)).extracting(s -> s.id())
                .containsExactly(theirs.sessionId());
        refused(() -> admin.images(id, otherGm, Principals.find(otherGm)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.deleteImage(id, image, otherGm, Principals.find(otherGm)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.mergeDuplicateImages(id, otherGm, Principals.find(otherGm)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.pictures(id, otherGm, Principals.find(otherGm)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.picturesSummary(id, otherGm, Principals.find(otherGm)),
                HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.deleteUnusedImages(id, new DeleteImagesRequest(List.of(image)), otherGm,
                Principals.find(otherGm)), HttpStatus.FORBIDDEN, "Only an admin may manage");
        refused(() -> admin.enter(id, otherGm, Principals.find(otherGm), browser),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or a superadmin");
        refused(() -> admin.export(id, otherGm, Principals.find(otherGm), browser, new MockHttpServletResponse()),
                HttpStatus.FORBIDDEN, "Only the campaign's owner or a superadmin");
        refused(() -> admin.delete(id, otherGm, browser), HttpStatus.FORBIDDEN, "Only the campaign's owner or an admin");
        assertThat(campaigns.existsById(id)).isTrue();
        assertThat(admin.list(player, Principals.find(player), browser)).isEmpty();
    }

    @Test
    void itsGameMasterDoes() {
        assertThat(admin.images(campaign.sessionId(), gm, Principals.find(gm))).hasSize(1);
        assertThat(admin.renameImage(campaign.sessionId(), image, new RenameImageRequest("Cave"), gm,
                Principals.find(gm)).name())
                .isEqualTo("Cave");
        assertThat(admin.mergeDuplicateImages(campaign.sessionId(), gm, Principals.find(gm)).merged()).isZero();
        UUID token = TestImages.store(imageService, campaign.sessionId(), campaign.participantId(), "orc",
                ImageType.TOKEN);
        assertThat(admin.pictures(campaign.sessionId(), gm, Principals.find(gm)).pictures()).hasSize(2);
        assertThat(admin.picturesSummary(campaign.sessionId(), gm, Principals.find(gm)).unused()).isEqualTo(2);
        assertThat(admin.deleteUnusedImages(campaign.sessionId(), new DeleteImagesRequest(List.of(token)), gm,
                Principals.find(gm)).deleted()).containsExactly(token);
        admin.deleteImage(campaign.sessionId(), image, gm, Principals.find(gm));
        assertThat(admin.images(campaign.sessionId(), gm, Principals.find(gm))).isEmpty();
    }
}
