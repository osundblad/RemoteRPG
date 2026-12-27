package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/** A browser keeps its twenty latest campaign logins; the board of one that ends for a later one closes with it. */
@SignInRequiredTest
class OldestLoginHttpTests {

    private static final int KEPT = 20;

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;

    private final ObjectMapper json = new ObjectMapper();

    private HttpTestClient approvedHost() throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        long telegramId = UniqueIds.next();
        String nonce = json.readTree(browser.post("/api/auth/telegram/start", "{}").body()).get("nonce").asString();
        Map<String, Object> result = signedByTelegram("123456:test-secret", Instant.now(), telegramId, "Hanna");
        assertThat(browser.post("/api/auth/telegram", json.writeValueAsString(Map.of("nonce", nonce,
                "result", result))).statusCode()).isEqualTo(200);
        AppUser user = identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId))
                .flatMap(identity -> users.findById(identity.getUserId())).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        users.save(user);
        return browser;
    }

    /** Makes a campaign, which logs the browser in to it; the login's participant. */
    private static String createCampaign(HttpTestClient browser, int number) throws Exception {
        HttpResponse<String> created = browser.post("/api/sessions", "{\"sessionName\":\"Campaign " + number + "\"}");
        assertThat(created.statusCode()).as("campaign " + number).isEqualTo(200);
        return HttpTestClient.json(created).get("participantId").asString();
    }

    private StompSession connect(HttpTestClient browser, String participant) throws Exception {
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        headers.add("Cookie", browser.cookieHeader());
        return new WebSocketStompClient(new StandardWebSocketClient())
                .connectAsync("ws://localhost:" + port + "/ws?participant=" + participant, headers,
                        new StompHeaders(), new StompSessionHandlerAdapter() {
                        }).get(30, TimeUnit.SECONDS);
    }

    private static boolean closedWithin(StompSession socket, Duration time) throws InterruptedException {
        long start = System.nanoTime();
        while (socket.isConnected() && System.nanoTime() - start < time.toNanos()) {
            Thread.sleep(20);
        }
        return !socket.isConnected();
    }

    @Test
    void theBoardOfTheOldestLoginClosesAsItEnds_andTheOthersStayOpen() throws Exception {
        HttpTestClient browser = approvedHost();
        StompSession oldest = connect(browser, createCampaign(browser, 1));
        StompSession second = connect(browser, createCampaign(browser, 2));
        for (int number = 3; number <= KEPT; number++) {
            createCampaign(browser, number);
        }
        assertThat(oldest.isConnected()).as("the oldest of twenty").isTrue();

        createCampaign(browser, KEPT + 1);

        assertThat(closedWithin(oldest, Duration.ofSeconds(10))).as("the oldest of twenty-one closed").isTrue();
        assertThat(second.isConnected()).as("the second oldest").isTrue();
        second.disconnect();
    }
}
