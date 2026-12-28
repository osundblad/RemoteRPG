package se.eris.rrpg.remoterpg;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.service.ImportPlaces;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.sql.DataSource;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.QuickWaits.await;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** A user's second import, from whichever browser, waits for their first, and nobody waits for it meanwhile. */
@SignInRequiredTest
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ImportPlacesHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    ImportPlaces places;
    @Autowired
    DataSource database;

    private final ObjectMapper json = new ObjectMapper();
    private final long account = UniqueIds.next();
    private HttpTestClient browser;
    private String key;

    @BeforeEach
    void signIn() throws Exception {
        browser = signedIn();
        AppUser user = users.findById(identities.findByProviderAndSubject(SignInProvider.TELEGRAM,
                String.valueOf(account)).orElseThrow().getUserId()).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        key = GeneratorOwner.ofUser(users.save(user).getId());
    }

    /** A browser of its own, signed in by the test's user. */
    private HttpTestClient signedIn() throws Exception {
        HttpTestClient on = new HttpTestClient(port);
        String nonce = json.readTree(on.post("/api/auth/telegram/start", "{}").body()).get("nonce").asString();
        assertThat(on.post("/api/auth/telegram", json.writeValueAsString(Map.of("nonce", nonce, "result",
                signedByTelegram("123456:test-secret", Instant.now(), account, "Ann")))).statusCode()).isEqualTo(200);
        return on;
    }

    /** Sends a small map file to the path. */
    private CompletableFuture<HttpResponse<String>> imported(HttpTestClient on, String path) throws Exception {
        String file = "{\"format\":0.3,\"resolution\":{\"map_origin\":{\"x\":0,\"y\":0},"
                + "\"map_size\":{\"x\":10,\"y\":6},\"pixels_per_grid\":100},\"image\":\""
                + Base64.getEncoder().encodeToString(TestImages.pngWithData(1000, 600, new byte[]{1})) + "\"}";
        String body = "--BB\r\nContent-Disposition: form-data; name=\"file\"; filename=\"cave.dd2vtt\"\r\n"
                + "Content-Type: application/json\r\n\r\n" + file + "\r\n--BB--\r\n";
        HttpRequest request = on.request(path).header("X-XSRF-TOKEN", on.xsrf())
                .header("Content-Type", "multipart/form-data; boundary=BB").timeout(Duration.ofSeconds(40))
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.US_ASCII)).build();
        return CompletableFuture.supplyAsync(() -> {
            try {
                return on.send(request, HttpResponse.BodyHandlers.ofString());
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }, task -> Thread.ofVirtual().start(task));
    }

    private int connectionsInUse() throws SQLException {
        return database.unwrap(HikariDataSource.class).getHikariPoolMXBean().getActiveConnections();
    }

    @Test
    void aNewCampaignFromAFileWaitsWithoutAConnection() throws Exception {
        HttpTestClient another = signedIn();
        CompletableFuture<HttpResponse<String>> second;
        try (ImportPlaces.Held _ = places.take(key, key)) {
            second = imported(another, "/api/admin/sessions/import");
            await().until(() -> places.waiting() == 1);
            await().untilAsserted(() -> assertThat(connectionsInUse()).isZero());
            assertThat(second).isNotDone();
        }
        assertThat(second.get(20, TimeUnit.SECONDS).statusCode()).isEqualTo(200);
        assertThat(places.asking()).as("places kept").isZero();
        assertThat(imported(browser, "/api/admin/sessions/import").get(20, TimeUnit.SECONDS).statusCode())
                .isEqualTo(200);
    }

    /** The campaign's players would wait for its turn too. */
    @Test
    void aMapWaitsWithoutTheCampaignsTurn() throws Exception {
        JsonNode campaign = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Cave\"}"));
        browser.participant(campaign.get("participantId").asString());
        UUID id = UUID.fromString(campaign.get("sessionId").asString());
        CompletableFuture<HttpResponse<String>> map;
        try (ImportPlaces.Held _ = places.take(key, key)) {
            map = imported(browser, "/api/sessions/" + id + "/maps/vtt/import");
            await().until(() -> places.waiting() == 1);
            HttpResponse<String> change = CompletableFuture.supplyAsync(() -> {
                try {
                    return browser.send("PUT", "/api/sessions/" + id + "/name", "{\"name\":\"Deep cave\"}");
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }, task -> Thread.ofVirtual().start(task)).get(8, TimeUnit.SECONDS);
            assertThat(change.statusCode()).as(change.body()).isBetween(200, 299);
            assertThat(map).isNotDone();
        }
        assertThat(map.get(20, TimeUnit.SECONDS).statusCode()).isEqualTo(200);
    }

    /** It is not carried out once the campaign login it came with is logged out. */
    @Test
    void anImportThatWaitsIsRefusedOnceItsLoginIsLoggedOut() throws Exception {
        JsonNode campaign = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Cave\"}"));
        browser.participant(campaign.get("participantId").asString());
        CompletableFuture<HttpResponse<String>> map;
        try (ImportPlaces.Held _ = places.take(key, key)) {
            map = imported(browser, "/api/sessions/" + campaign.get("sessionId").asString() + "/maps/vtt/import");
            await().until(() -> places.waiting() == 1);
            assertThat(browser.post("/api/logout", "{}").statusCode()).isEqualTo(200);
        }
        assertThat(map.get(20, TimeUnit.SECONDS).statusCode()).isEqualTo(401);
        assertThat(places.asking()).as("places kept").isZero();
    }
}
