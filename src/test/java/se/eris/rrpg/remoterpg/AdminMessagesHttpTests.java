package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.Users;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** An admin's own messages on Telegram, on the Users page: who has them, the choice, and the message to try them. */
@SignInRequiredTest
class AdminMessagesHttpTests {

    private static final String PATH = "/api/admin/messages";

    @LocalServerPort
    int port;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;

    private final ObjectMapper json = new ObjectMapper();
    private long telegramId;
    private HttpTestClient browser;
    private UUID userId;

    @BeforeEach
    void aUserSignedInWithTelegram() throws Exception {
        telegramId = System.nanoTime();
        browser = new HttpTestClient(port);
        String nonce = json.readTree(browser.post("/api/auth/telegram/start", "{}").body()).get("nonce").asString();
        assertThat(browser.post("/api/auth/telegram", json.writeValueAsString(Map.of("nonce", nonce, "result",
                signedByTelegram("123456:test-secret", Instant.now(), telegramId, "T" + telegramId)))).statusCode())
                .isEqualTo(200);
        userId = identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId))
                .orElseThrow().getUserId();
    }

    private void make(UserStatus status, boolean admin) {
        AppUser user = repository.findById(userId).orElseThrow();
        user.setStatus(status);
        user.setAdmin(admin);
        repository.save(user);
    }

    private JsonNode messages() throws Exception {
        return HttpTestClient.json(browser.get(PATH));
    }

    @Test
    void theyAreOnUntilTurnedOff_andTurnedOffTheAdminIsNotAmongThoseTold() throws Exception {
        make(UserStatus.APPROVED, true);
        assertThat(messages().toString()).isEqualTo("{\"bot\":true,\"connected\":true,\"outages\":true}");
        assertThat(users.chatsForOutages()).containsEntry(userId, String.valueOf(telegramId));

        HttpResponse<String> off = browser.send("PUT", PATH, "{\"outages\":false}");

        assertThat(HttpTestClient.json(off).get("outages").asBoolean()).isFalse();
        assertThat(messages().get("outages").asBoolean()).isFalse();
        assertThat(users.chatsForOutages()).doesNotContainKey(userId);
    }

    /** The two choices are saved from different pages: neither puts back the other. */
    @Test
    void theChoiceAndTheToolsForNewCampaignsDoNotUndoEachOther() throws Exception {
        make(UserStatus.APPROVED, true);
        browser.send("PUT", "/api/me/settings", "{\"newCampaignTools\":[\"NOTES\"]}");
        browser.send("PUT", PATH, "{\"outages\":false}");
        assertThat(repository.findById(userId).orElseThrow().getSettings().newCampaignTools())
                .containsExactly(BoardTool.NOTES);

        browser.send("PUT", "/api/me/settings", "{\"newCampaignTools\":[\"DRAW\"]}");

        assertThat(messages().get("outages").asBoolean()).isFalse();
    }

    @Test
    void whoIsNoAdminNowIsNeitherToldNorMayChooseOrTry() throws Exception {
        make(UserStatus.APPROVED, false);

        assertThat(users.chatsForOutages()).doesNotContainKey(userId);
        assertThat(browser.get(PATH).statusCode()).isEqualTo(403);
        assertThat(browser.send("PUT", PATH, "{\"outages\":true}").statusCode()).isEqualTo(403);
        assertThat(browser.post(PATH + "/test", "{}").statusCode()).isEqualTo(403);

        make(UserStatus.BLOCKED, true);
        assertThat(users.chatsForOutages()).doesNotContainKey(userId);
        assertThat(new HttpTestClient(port).get(PATH).statusCode()).isIn(401, 403);
    }

    /** The address rule for the admin pages lets the GM of a campaign through too. */
    @Test
    void aGmWhoIsNoAdminMayNeitherSeeNorChooseNorTry() throws Exception {
        make(UserStatus.APPROVED, false);
        assertThat(browser.post("/api/sessions", "{\"sessionName\":\"Mine\",\"displayName\":\"GM\"}").statusCode())
                .isEqualTo(200);

        for (HttpResponse<String> answer : List.of(browser.get(PATH),
                browser.send("PUT", PATH, "{\"outages\":false}"), browser.post(PATH + "/test", "{}"))) {
            assertThat(answer.statusCode()).isEqualTo(403);
            assertThat(answer.body()).contains("Only an admin can do that");
        }
        assertThat(users.onTelegram(userId).outageMessages()).isTrue();
    }

    /** Telegram is a closed port in these tests. */
    @Test
    void theTestMessageSaysThatTelegramCouldNotBeReached() throws Exception {
        make(UserStatus.APPROVED, true);

        assertThat(browser.post(PATH + "/test", "{}").body()).isEqualTo("{\"sent\":\"NOT_NOW\"}");
    }
}
