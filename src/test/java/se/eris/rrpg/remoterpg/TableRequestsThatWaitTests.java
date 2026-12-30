package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.GeneratorServiceProbe;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import se.eris.rrpg.remoterpg.service.HeavyWorkProbe;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * Requests about tables that wait, for a place to roll or for another change of the project, as the app is wired: one
 * whose campaign login is logged out meanwhile is not carried out, and none waits without an end.
 */
@SignInRequiredTest
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class TableRequestsThatWaitTests {

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    GeneratorService generator;
    @Autowired
    HeavyWork heavy;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;
    private GeneratorUser user;
    private UUID project;

    @BeforeEach
    void signIn() throws Exception {
        long account = UniqueIds.next();
        browser = new HttpTestClient(port);
        String nonce = json.readTree(browser.post("/api/auth/telegram/start", "{}").body()).get("nonce").asString();
        assertThat(browser.post("/api/auth/telegram", json.writeValueAsString(Map.of("nonce", nonce, "result",
                signedByTelegram("123456:test-secret", Instant.now(), account, "Ann")))).statusCode()).isEqualTo(200);
        AppUser ann = users.findById(identities.findByProviderAndSubject(SignInProvider.TELEGRAM,
                String.valueOf(account)).orElseThrow().getUserId()).orElseThrow();
        ann.setStatus(UserStatus.APPROVED);
        String owner = GeneratorOwner.ofUser(users.save(ann).getId());
        var campaign = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Cave\"}"));
        browser.participant(campaign.get("participantId").asString());
        user = new GeneratorUser(new ParticipantPrincipal(UUID.fromString(campaign.get("participantId").asString()),
                UUID.fromString(campaign.get("sessionId").asString()), Role.GM), owner);
        project = UUID.fromString(HttpTestClient.json(browser.post("/api/generator/projects",
                "{\"name\":\"Rules\",\"description\":\"\",\"isPublic\":false}")).get("id").asString());
    }

    private CompletableFuture<HttpResponse<String>> posted(String path, String body) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return browser.post("/api/generator/projects/" + project + path, body);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }, task -> Thread.ofVirtual().start(task));
    }

    private void logOut() throws Exception {
        assertThat(browser.post("/api/logout", "{}").statusCode()).isEqualTo(200);
    }

    @Test
    void aChangeThatWaitedForAnotherIsRefusedOnceItsLoginIsLoggedOut() throws Exception {
        CompletableFuture<HttpResponse<String>> change;
        try (GeneratorServiceProbe.Held _ = GeneratorServiceProbe.hold(generator, project)) {
            change = posted("/forms", "{\"name\":\"orc.txt\",\"content\":\"An orc\"}");
            await().until(() -> GeneratorServiceProbe.waits(generator, project));
            logOut();
        }

        assertThat(change.get(20, TimeUnit.SECONDS).statusCode()).isEqualTo(401);
        assertThat(generator.forms(user.actor(), user.owner(), project)).isEmpty();
    }

    @Test
    void aChangeWaitsNoLongerThanItMay() throws Exception {
        Duration before = GeneratorServiceProbe.waitAtMost(generator, Duration.ofMillis(200));
        try (GeneratorServiceProbe.Held _ = GeneratorServiceProbe.hold(generator, project)) {
            assertThat(posted("/forms", "{\"name\":\"orc.txt\",\"content\":\"An orc\"}").get(20, TimeUnit.SECONDS)
                    .statusCode()).isEqualTo(429);
        } finally {
            GeneratorServiceProbe.waitAtMost(generator, before);
        }
        assertThat(posted("/forms", "{\"name\":\"orc.txt\",\"content\":\"An orc\"}").get(20, TimeUnit.SECONDS)
                .statusCode()).isEqualTo(200);
    }

    @Test
    void aRollThatWaitedForAPlaceIsRefusedOnceItsLoginIsLoggedOut() throws Exception {
        CountDownLatch goOn = new CountDownLatch(1);
        CountDownLatch begun = new CountDownLatch(HeavyWorkProbe.rollsOfEach());
        CompletableFuture<HttpResponse<String>> roll;
        try {
            for (int i = 0; i < HeavyWorkProbe.rollsOfEach(); i++) {
                Thread.ofVirtual().start(() -> heavy.of(user, () -> {
                    begun.countDown();
                    await().atMost(Duration.ofSeconds(30)).until(() -> goOn.getCount() == 0);
                    return true;
                }));
            }
            begun.await();
            roll = posted("/roll", "{\"table\":\"loot\",\"times\":1}");
            await().until(() -> HeavyWorkProbe.waiting(heavy) == 1);
            logOut();
        } finally {
            goOn.countDown();
        }

        assertThat(roll.get(20, TimeUnit.SECONDS).statusCode()).isEqualTo(401);
    }
}
