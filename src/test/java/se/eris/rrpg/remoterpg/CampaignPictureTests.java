package se.eris.rrpg.remoterpg;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignPicture;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * A campaign's picture: the GM makes one of its images the picture, and the home page of everybody in it lists the
 * campaign with that picture and its game master's name, served to them whichever campaign their tab is in.
 */
@ApplicationTest
class CampaignPictureTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    ImageService images;
    @Autowired
    CampaignPicture campaignPicture;
    @Autowired
    GameSessionRepository campaigns;

    @Nested
    class Choosing {

        TestCampaign campaign;
        UUID picture;

        @BeforeEach
        void setUp() {
            campaign = TestCampaign.create(sessions, members, snapshots, "Pictured", "Alice");
            picture = TestImages.storeBackground(images, campaign.gm(), campaign.sessionId());
        }

        @Test
        void theGmMakesOneOfTheCampaignsImagesItsPicture_andTakesItAwayAgain() {
            BoardEvent chosen = campaignPicture.update(campaign.gm(), campaign.sessionId(), picture);

            assertThat(chosen.settings().campaignImageId()).isEqualTo(picture);
            assertThat(campaigns.require(campaign.sessionId()).getRules().campaignImageId()).isEqualTo(picture);

            BoardEvent removed = campaignPicture.update(campaign.gm(), campaign.sessionId(), null);

            assertThat(removed.settings().campaignImageId()).isNull();
            assertThat(campaigns.require(campaign.sessionId()).getRules().campaignImageId()).isNull();
        }

        @Test
        void onlyTheGmChoosesIt() {
            refused(() -> campaignPicture.update(campaign.player(), campaign.sessionId(), picture),
                    HttpStatus.FORBIDDEN, "");
            assertThat(campaigns.require(campaign.sessionId()).getRules().campaignImageId()).isNull();
        }

        @Test
        void anImageOfAnotherCampaignOrNoneIsRefused() {
            TestCampaign other = TestCampaign.create(sessions, snapshots, "Other");
            UUID theirs = TestImages.storeBackground(images, other.gm(), other.sessionId());

            refused(() -> campaignPicture.update(campaign.gm(), campaign.sessionId(), theirs),
                    HttpStatus.BAD_REQUEST, "not one of the campaign's");
            refused(() -> campaignPicture.update(campaign.gm(), campaign.sessionId(), UUID.randomUUID()),
                    HttpStatus.BAD_REQUEST, "not one of the campaign's");
        }
    }

    @Nested
    class OnTheHomePage {

        @Autowired
        MockMvc mvc;
        @Autowired
        JsonMapper json;
        @Autowired
        Users users;
        @Autowired
        AppUserRepository appUsers;

        /** A browser: its cookies as the server last set them, and the sign-in it sends with each request, if any. */
        private final class Browser {
            private final List<Cookie> cookies = new ArrayList<>();
            private OAuth2AuthenticationToken signIn;

            MvcResult perform(MockHttpServletRequestBuilder request) throws Exception {
                if (!cookies.isEmpty()) {
                    request.cookie(cookies.toArray(Cookie[]::new));
                }
                if (signIn != null) {
                    request.with(authentication(signIn));
                }
                MvcResult result = mvc.perform(request.with(xsrfToken())).andReturn();
                for (Cookie set : result.getResponse().getCookies()) {
                    cookies.removeIf(kept -> kept.getName().equals(set.getName()));
                    cookies.add(set);
                }
                return result;
            }

            JsonNode ok(MockHttpServletRequestBuilder request) throws Exception {
                MvcResult result = perform(request);
                assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString())
                        .isEqualTo(200);
                return json.readTree(result.getResponse().getContentAsString());
            }

            /** Creates a campaign as its game master {@code gmName}, logged in to it. */
            JsonNode create(String name, String gmName) throws Exception {
                return ok(MockMvcRequestBuilders.post("/api/sessions").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("sessionName", name, "displayName", gmName))));
            }

            /** Joins with the join code as a player, logged in to the campaign. */
            JsonNode join(String joinCode, String name) throws Exception {
                return ok(MockMvcRequestBuilders.post("/api/sessions/join").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("joinCode", joinCode, "displayName", name))));
            }

            /** The browser's campaigns as the home page lists them, by name. */
            Map<String, JsonNode> logins() throws Exception {
                Map<String, JsonNode> byName = new java.util.LinkedHashMap<>();
                ok(MockMvcRequestBuilders.get("/api/me/logins"))
                        .forEach(login -> byName.put(login.get("sessionName").asString(), login));
                return byName;
            }

            /** The picture of the participant's campaign, as the home page asks for it. */
            MvcResult picture(String participantId) throws Exception {
                return perform(MockMvcRequestBuilders.get("/api/me/logins/" + participantId + "/picture"));
            }
        }

        /** A campaign made over HTTP by its GM "Gwen", with a background image stored, and its picture chosen. */
        private JsonNode pictured(Browser gm, String name) throws Exception {
            JsonNode campaign = gm.create(name, "Gwen");
            UUID sessionId = UUID.fromString(campaign.get("sessionId").asString());
            ParticipantPrincipal gwen = new ParticipantPrincipal(
                    UUID.fromString(campaign.get("participantId").asString()), sessionId, Role.GM);
            UUID image = TestImages.storeBackground(images, gwen, sessionId);
            JsonNode saved = gm.ok(MockMvcRequestBuilders.put("/api/sessions/" + sessionId + "/picture")
                    .contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsString(Map.of("imageId", image.toString()))));
            assertThat(saved.get("imageId").asString()).isEqualTo(image.toString());
            return campaign;
        }

        @Test
        void everybodyInTheCampaignSeesItsPictureAndItsGameMaster() throws Exception {
            String tag = tag();
            Browser gm = new Browser();
            JsonNode campaign = pictured(gm, "Castle " + tag);
            Browser player = new Browser();
            JsonNode alice = player.join(campaign.get("joinCode").asString(), "Alice");
            // The player's tab is in another campaign now: the picture is still theirs to see.
            player.create("Elsewhere " + tag, "Alice");

            JsonNode listed = player.logins().get("Castle " + tag);
            assertThat(listed.get("gmName").asString()).isEqualTo("Gwen");
            assertThat(listed.get("imageId").isNull()).isFalse();
            MvcResult picture = player.picture(alice.get("participantId").asString());
            assertThat(picture.getResponse().getStatus()).isEqualTo(200);
            assertThat(picture.getResponse().getContentType()).isEqualTo("image/png");
            assertThat(picture.getResponse().getContentAsByteArray()).startsWith((byte) 0x89, (byte) 'P');

            JsonNode own = gm.logins().get("Castle " + tag);
            assertThat(own.get("gmName").asString()).isEqualTo("Gwen");
            assertThat(gm.picture(own.get("participantId").asString()).getResponse().getStatus()).isEqualTo(200);
        }

        @Test
        void aCampaignWithoutAPictureHasNone_andAStrangerGetsNoneOfTheirs() throws Exception {
            String tag = tag();
            Browser gm = new Browser();
            JsonNode plain = gm.create("Plain " + tag, "Gwen");
            JsonNode pictured = pictured(gm, "Pictured " + tag);

            JsonNode listed = gm.logins().get("Plain " + tag);
            assertThat(listed.get("imageId").isNull()).isTrue();
            assertThat(listed.get("gmName").asString()).isEqualTo("Gwen");
            refused(() -> {
                throw gm.picture(plain.get("participantId").asString()).getResolvedException();
            }, HttpStatus.NOT_FOUND, "no picture");

            Browser stranger = new Browser();
            stranger.create("Mine " + tag, "Sam");
            refused(() -> {
                throw stranger.picture(pictured.get("participantId").asString()).getResolvedException();
            }, HttpStatus.NOT_FOUND, "Not your campaign");
        }

        @Test
        void aSignedInMemberSeesItOnABrowserNeverLoggedInToIt() throws Exception {
            String tag = tag();
            OAuth2AuthenticationToken owner = approvedUser("Owner " + tag);
            Browser elsewhere = new Browser();
            elsewhere.signIn = owner;
            JsonNode campaign = pictured(elsewhere, "Owned " + tag);

            Browser browser = new Browser();
            browser.signIn = owner;

            assertThat(browser.logins().get("Owned " + tag).get("imageId").isNull()).isFalse();
            assertThat(browser.picture(campaign.get("participantId").asString()).getResponse().getStatus())
                    .isEqualTo(200);
            browser.signIn = null; // signed out, and never logged in to a campaign here
            assertThat(browser.picture(campaign.get("participantId").asString()).getResponse().getStatus())
                    .isNotEqualTo(200);
        }

        /** An approved user signed in with Google under the name, as a request carries the sign-in. */
        private OAuth2AuthenticationToken approvedUser(String name) {
            String subject = UUID.randomUUID().toString();
            String email = "picture-" + subject + "@example.com";
            Users.Account account = Users.Account.google(subject, email, true, name);
            users.signedIn(account, null);
            AppUser user = users.userOf(account).orElseThrow();
            user.setStatus(UserStatus.APPROVED);
            appUsers.save(user);
            DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                    Map.of("sub", subject, "email", email, "email_verified", true, "name", name), "sub");
            return new OAuth2AuthenticationToken(google, List.of(), "google");
        }

        /** A word of its own, for the names a test makes in the shared database. */
        private static String tag() {
            return UUID.randomUUID().toString().substring(0, 8);
        }
    }
}
