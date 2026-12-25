package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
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

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;

/**
 * Deleting an account over HTTP: one's own ({@code /api/me/account}), which signs this browser out of it and of its
 * campaigns, and another user's on the Users page ({@code /api/admin/users/{id}}), for admins only.
 */
@ApplicationTest
class AccountHttpTests {

    @Autowired
    MockMvc mvc;
    @Autowired
    JsonMapper json;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository appUsers;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> httpSessions;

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

        /** Signs the browser in as the server does: an HTTP session holding the sign-in, which its cookie names. */
        String signInBySession(OAuth2AuthenticationToken token) {
            String id = saved(httpSessions, token);
            cookies.add(new Cookie("SESSION",
                    Base64.getEncoder().encodeToString(id.getBytes(StandardCharsets.UTF_8))));
            return id;
        }

        int status(MockHttpServletRequestBuilder request) throws Exception {
            return perform(request).getResponse().getStatus();
        }

        JsonNode ok(MockHttpServletRequestBuilder request) throws Exception {
            MvcResult result = perform(request);
            assertThat(result.getResponse().getStatus()).as(result.getResponse().getContentAsString())
                    .isEqualTo(200);
            String body = result.getResponse().getContentAsString();
            return body.isEmpty() ? null : json.readTree(body);
        }
    }

    /** A user signed in with Google under the name, approved (an admin if asked), as a request carries the sign-in. */
    private record SignedIn(AppUser user, OAuth2AuthenticationToken token) {
    }

    private SignedIn approvedUser(String name, boolean admin) {
        String subject = UUID.randomUUID().toString();
        String email = "account-" + subject + "@example.com";
        Users.Account account = Users.Account.google(subject, email, true, name);
        users.signedIn(account, null);
        AppUser user = users.userOf(account).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(admin);
        appUsers.save(user);
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", subject, "email", email, "email_verified", true, "name", name), "sub");
        return new SignedIn(user, new OAuth2AuthenticationToken(google, List.of(), "google"));
    }

    /** A new session of the repository holding the sign-in, saved: its id. */
    private static <S extends Session> String saved(SessionRepository<S> repository,
                                                    OAuth2AuthenticationToken signIn) {
        S session = repository.createSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(signIn));
        repository.save(session);
        return session.getId();
    }

    private static String tag() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    @Test
    void deletingOnesOwnAccountSignsThisBrowserOutOfItAndItsCampaigns() throws Exception {
        String tag = tag();
        SignedIn me = approvedUser("Leaver " + tag, false);
        Browser browser = new Browser();
        String session = browser.signInBySession(me.token());
        browser.ok(MockMvcRequestBuilders.post("/api/sessions").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("sessionName", "Mine " + tag))));
        assertThat(browser.status(MockMvcRequestBuilders.get("/api/me"))).as("in the campaign").isEqualTo(200);
        JsonNode preview = browser.ok(MockMvcRequestBuilders.get("/api/me/account"));
        assertThat(preview.get("displayName").asString()).isEqualTo("Leaver " + tag);
        assertThat(preview.get("ownedCampaigns").get(0).asString()).isEqualTo("Mine " + tag);

        browser.ok(MockMvcRequestBuilders.delete("/api/me/account"));

        assertThat(appUsers.findById(me.user().getId())).isEmpty();
        assertThat(httpSessions.findById(session)).isNull();
        assertThat(browser.status(MockMvcRequestBuilders.get("/api/me/account"))).as("signed out").isEqualTo(401);
        assertThat(browser.status(MockMvcRequestBuilders.get("/api/me"))).as("out of the campaign").isEqualTo(401);
    }

    @Test
    void nobodyDeletesAnAccountWithoutSigningIn() throws Exception {
        Browser browser = new Browser();

        assertThat(browser.status(MockMvcRequestBuilders.get("/api/me/account"))).isEqualTo(401);
        assertThat(browser.status(MockMvcRequestBuilders.delete("/api/me/account"))).isEqualTo(401);
    }

    @Test
    void anAdminDeletesAnotherUsersAccountOnTheUsersPage_nobodyElse() throws Exception {
        String tag = tag();
        SignedIn deleted = approvedUser("Deleted " + tag, false);
        Browser plain = new Browser();
        plain.signIn = approvedUser("Plain " + tag, false).token();
        Browser admin = new Browser();
        admin.signIn = approvedUser("Admin " + tag, true).token();
        String path = "/api/admin/users/" + deleted.user().getId();

        assertThat(plain.status(MockMvcRequestBuilders.get(path + "/deletion"))).isEqualTo(403);
        assertThat(plain.status(MockMvcRequestBuilders.delete(path))).isEqualTo(403);
        assertThat(admin.ok(MockMvcRequestBuilders.get(path + "/deletion")).get("displayName").asString())
                .isEqualTo("Deleted " + tag);

        admin.ok(MockMvcRequestBuilders.delete(path));

        assertThat(appUsers.findById(deleted.user().getId())).isEmpty();
    }
}
