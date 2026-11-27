package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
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
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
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
 * Entering a campaign of the browser's logins ({@code POST /api/me/logins/{participantId}}), as the campaign list of a
 * new tab does: one the browser is logged in to already, one the signed-in user owns though this browser never logged
 * in to it, and as a player for a GM who asks to. Any other participant is not found.
 */
@ApplicationTest
class EnterCampaignHttpTests {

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

        /** Sends the request and expects 200; its body. */
        JsonNode ok(MockHttpServletRequestBuilder request) throws Exception {
            MvcResult result = perform(request);
            assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString())
                    .isEqualTo(200);
            return json.readTree(result.getResponse().getContentAsString());
        }

        /** Creates a campaign, logged in to it as its game master. */
        JsonNode create(String name) throws Exception {
            return ok(MockMvcRequestBuilders.post("/api/sessions").contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsString(Map.of("sessionName", name, "displayName", "GM"))));
        }

        /** Enters the participant's campaign, as a player if asked. */
        MvcResult enter(JsonNode login, boolean asPlayer) throws Exception {
            return enter(login.get("participantId").asString(), asPlayer);
        }

        MvcResult enter(String participantId, boolean asPlayer) throws Exception {
            return perform(MockMvcRequestBuilders.post("/api/me/logins/" + participantId)
                    .param("asPlayer", String.valueOf(asPlayer)));
        }

        /** The campaign login a request that names none acts as: the one entered last. */
        JsonNode me() throws Exception {
            return ok(MockMvcRequestBuilders.get("/api/me"));
        }

        /** The names of the browser's campaigns, the one entered last first. */
        List<String> logins() throws Exception {
            List<String> names = new ArrayList<>();
            ok(MockMvcRequestBuilders.get("/api/me/logins")).forEach(login -> names.add(login.get("sessionName")
                    .asString()));
            return names;
        }
    }

    @Test
    void enteringTheOlderOfTwoLoginsMakesItTheBrowsersCampaign() throws Exception {
        String tag = tag();
        Browser browser = new Browser();
        JsonNode older = browser.create("Older " + tag);
        browser.create("Newer " + tag);
        assertThat(browser.me().get("sessionName").asString()).isEqualTo("Newer " + tag);

        MvcResult entered = browser.enter(older, false);

        assertThat(entered.getResponse().getStatus()).isEqualTo(200);
        JsonNode info = json.readTree(entered.getResponse().getContentAsString());
        assertThat(info.get("sessionId").asString()).isEqualTo(older.get("sessionId").asString());
        assertThat(info.get("role").asString()).isEqualTo("GM");
        assertThat(info.get("joinCode").asString()).isEqualTo(older.get("joinCode").asString());
        assertThat(info.get("asPlayer").asBoolean()).isFalse();
        assertThat(browser.me().get("participantId").asString())
                .isEqualTo(older.get("participantId").asString());
        assertThat(browser.logins()).containsExactly("Older " + tag, "Newer " + tag);
    }

    @Test
    void aGameMasterEnteringAsAPlayerGetsThePlayersView() throws Exception {
        String tag = tag();
        Browser browser = new Browser();
        JsonNode campaign = browser.create("As player " + tag);

        MvcResult entered = browser.enter(campaign, true);

        assertThat(entered.getResponse().getStatus()).isEqualTo(200);
        JsonNode info = json.readTree(entered.getResponse().getContentAsString());
        assertThat(info.get("role").asString()).isEqualTo("PLAYER");
        assertThat(info.get("asPlayer").asBoolean()).isTrue();
        assertThat(info.get("joinCode").isNull()).as("a player sees no join code").isTrue();
        JsonNode me = browser.me();
        assertThat(me.get("role").asString()).isEqualTo("PLAYER");
        assertThat(me.get("asPlayer").asBoolean()).isTrue();

        // Entered again as the GM, the browser has the GM's view back.
        browser.enter(campaign, false);
        assertThat(browser.me().get("role").asString()).isEqualTo("GM");
        assertThat(browser.me().get("asPlayer").asBoolean()).isFalse();
    }

    @Test
    void aSignedInOwnerEntersTheirCampaignOnABrowserNeverLoggedInToIt() throws Exception {
        String tag = tag();
        OAuth2AuthenticationToken owner = approvedUser("Owner " + tag);
        Browser elsewhere = new Browser();
        elsewhere.signIn = owner;
        JsonNode campaign = elsewhere.create("Owned " + tag);
        Browser browser = new Browser();
        browser.signIn = owner;
        assertThat(browser.logins()).as("the user's campaigns, though not logged in to here")
                .contains("Owned " + tag);
        assertThat(browser.perform(MockMvcRequestBuilders.get("/api/me")).getResponse().getStatus())
                .as("no campaign login yet").isNotEqualTo(200);

        MvcResult entered = browser.enter(campaign, false);

        assertThat(entered.getResponse().getStatus()).isEqualTo(200);
        JsonNode info = json.readTree(entered.getResponse().getContentAsString());
        assertThat(info.get("sessionId").asString()).isEqualTo(campaign.get("sessionId").asString());
        assertThat(info.get("role").asString()).isEqualTo("GM");
        assertThat(info.get("owner").asBoolean()).isTrue();
        browser.signIn = null; // the campaign login is kept in the browser's session now
        assertThat(browser.me().get("participantId").asString())
                .isEqualTo(campaign.get("participantId").asString());
    }

    @Test
    void aParticipantNobodyHasIsNotFound() throws Exception {
        Browser browser = new Browser();
        browser.create("Unknown " + tag());
        browser.signIn = approvedUser("Seeker " + tag());

        MvcResult entered = browser.enter(UUID.randomUUID().toString(), false);

        assertThat(entered.getResponse().getStatus()).isEqualTo(404);
        refused(() -> {
            throw entered.getResolvedException();
        }, HttpStatus.NOT_FOUND, "Not your campaign");
    }

    @Test
    void anotherBrowsersCampaignIsNotFound_signedInOrNot() throws Exception {
        String tag = tag();
        JsonNode theirs = new Browser().create("Theirs " + tag);
        Browser browser = new Browser();
        browser.create("Mine " + tag);

        refused(() -> {
            throw browser.enter(theirs, false).getResolvedException();
        }, HttpStatus.NOT_FOUND, "Not your campaign");
        browser.signIn = approvedUser("Stranger " + tag);
        refused(() -> {
            throw browser.enter(theirs, false).getResolvedException();
        }, HttpStatus.NOT_FOUND, "Not your campaign");
        assertThat(browser.me().get("sessionName").asString()).isEqualTo("Mine " + tag);
    }

    /** An approved user signed in with Google under the name, as a request carries the sign-in. */
    private OAuth2AuthenticationToken approvedUser(String name) {
        String subject = UUID.randomUUID().toString();
        String email = "enter-" + subject + "@example.com";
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
