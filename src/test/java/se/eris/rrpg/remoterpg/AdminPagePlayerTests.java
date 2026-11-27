package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.junit.jupiter.api.function.Executable;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RenameImageRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.web.AdminSessionController;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The Game sessions page without the sign-in gate (see AccessControl.md), where anyone may create a campaign: a
 * campaign's game master manages it; its players, and the game masters of other campaigns, manage nothing of it.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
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
    StoredImageRepository images;

    SessionInfo campaign;
    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID image;

    @BeforeEach
    void setUp() {
        campaign = sessions.create(new CreateSessionRequest("Players' campaign", "GM"));
        gm = new ParticipantPrincipal(campaign.participantId(), campaign.sessionId(), Role.GM);
        SessionInfo joined = members.join(new JoinSessionRequest(campaign.joinCode(), "Pat", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), campaign.sessionId(), Role.PLAYER);
        image = images.save(new StoredImage(campaign.sessionId(), "cave", ImageType.BACKGROUND, "image/png",
                new byte[]{1})).getId();
    }

    private static void refused(Executable call) {
        assertThatThrownBy(call::execute).isInstanceOf(ResponseStatusException.class)
                .satisfies(e -> assertThat(((ResponseStatusException) e).getStatusCode())
                        .isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void aPlayerManagesNothingOfTheirCampaign() {
        UUID id = campaign.sessionId();
        MockHttpServletRequest browser = new MockHttpServletRequest();

        refused(() -> admin.images(id, player));
        refused(() -> admin.renameImage(id, image, new RenameImageRequest("Mine now"), player));
        refused(() -> admin.imageData(id, image, null, player));
        refused(() -> admin.importImages(id, new MockMultipartFile("file", new byte[0]), ImageType.TOKEN, player));
        refused(() -> admin.enter(id, player, browser));
        refused(() -> admin.export(id, player, browser, new MockHttpServletResponse()));
        refused(() -> admin.delete(id, player));
        assertThat(campaigns.existsById(id)).isTrue();
    }

    @Test
    void theGameMasterOfAnotherCampaignManagesNothingOfIt() {
        SessionInfo theirs = sessions.create(new CreateSessionRequest("Someone else's", "Mallory"));
        var otherGm = new ParticipantPrincipal(theirs.participantId(), theirs.sessionId(), Role.GM);
        UUID id = campaign.sessionId();
        MockHttpServletRequest browser = new MockHttpServletRequest();

        assertThat(admin.list(otherGm, browser)).extracting(s -> s.id()).containsExactly(theirs.sessionId());
        refused(() -> admin.images(id, otherGm));
        refused(() -> admin.enter(id, otherGm, browser));
        refused(() -> admin.export(id, otherGm, browser, new MockHttpServletResponse()));
        refused(() -> admin.delete(id, otherGm));
        assertThat(campaigns.existsById(id)).isTrue();
        assertThat(admin.list(player, browser)).isEmpty();
    }

    @Test
    void itsGameMasterDoes() {
        assertThat(admin.images(campaign.sessionId(), gm)).hasSize(1);
        assertThat(admin.renameImage(campaign.sessionId(), image, new RenameImageRequest("Cave"), gm).name())
                .isEqualTo("Cave");
    }
}
