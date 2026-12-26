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
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * Removing a way to sign in over HTTP: the devices signed in with it are signed out at once, also of the campaigns they
 * were logged in to with it, and are told why; those signed in with another one go on.
 */
@SignInRequiredTest
class SignInWaysHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;

    private final ObjectMapper json = new ObjectMapper();

    private static long uniqueId() {
        return UniqueIds.next();
    }

    /** Signs the browser in with a Telegram account; returns the answer's status. */
    private int signIn(HttpTestClient on, long telegramId) throws Exception {
        String nonce = json.readTree(on.post("/api/auth/telegram/start", "{}").body()).get("nonce").asString();
        return on.post("/api/auth/telegram", json.writeValueAsString(Map.of("nonce", nonce, "result",
                signedByTelegram("123456:test-secret", Instant.now(), telegramId, "T" + telegramId)))).statusCode();
    }

    private HttpTestClient signedIn(long telegramId) throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        assertThat(signIn(browser, telegramId)).isEqualTo(200);
        return browser;
    }

    /** Adds a Telegram account to the account signed in on the browser, which is then signed in with it. */
    private void add(HttpTestClient on, long telegramId) throws Exception {
        assertThat(on.post("/api/auth/link", "{}").statusCode()).isEqualTo(200);
        assertThat(signIn(on, telegramId)).isEqualTo(200);
    }

    private UserIdentity way(long telegramId) {
        return identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId)).orElseThrow();
    }

    /** Makes the way one that was added so many days ago: after a week with another, the oldest may go. */
    private void addedDaysAgo(long telegramId, int days) {
        UserIdentity way = way(telegramId);
        way.setCreatedAt(Instant.now().minus(Duration.ofDays(days)));
        identities.save(way);
    }

    private AppUser approve(long telegramId, boolean admin) {
        AppUser user = repository.findById(way(telegramId).getUserId()).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(admin);
        return repository.save(user);
    }

    private static JsonNode status(HttpTestClient on) throws Exception {
        return HttpTestClient.json(on.get("/api/auth/status"));
    }

    private static boolean isSignedIn(HttpTestClient on) throws Exception {
        return !status(on).get("role").isNull();
    }

    private static int remove(HttpTestClient on, UUID way) throws Exception {
        return on.send("DELETE", "/api/me/sign-ins/" + way, "").statusCode();
    }

    private StompSession connect(HttpTestClient browser, String participant) throws Exception {
        WebSocketHttpHeaders headers = new WebSocketHttpHeaders();
        headers.add("Cookie", browser.cookieHeader());
        return new WebSocketStompClient(new StandardWebSocketClient())
                .connectAsync("ws://localhost:" + port + "/ws?participant=" + participant, headers,
                        new StompHeaders(), new StompSessionHandlerAdapter() {
                        }).get(30, TimeUnit.SECONDS);
    }

    private static boolean closes(StompSession socket) throws InterruptedException {
        long until = System.nanoTime() + Duration.ofSeconds(5).toNanos();
        while (socket.isConnected() && System.nanoTime() < until) {
            Thread.sleep(20);
        }
        return !socket.isConnected();
    }

    @Test
    void removingOneSignsOutTheDevicesSignedInWithIt_andOnlyThose() throws Exception {
        long oldId = uniqueId();
        long addedId = uniqueId();
        HttpTestClient phone = signedIn(oldId);
        approve(oldId, false);
        add(phone, addedId);
        HttpTestClient laptop = signedIn(oldId);
        String game = HttpTestClient.json(laptop.post("/api/sessions", "{\"sessionName\":\"Kept game\"}"))
                .get("participantId").asString();
        String phones = HttpTestClient.json(phone.post("/api/sessions", "{\"sessionName\":\"Phone's game\"}"))
                .get("participantId").asString();
        StompSession laptopBoard = connect(laptop, game);
        StompSession phoneBoard = connect(phone, phones);

        JsonNode listed = HttpTestClient.json(laptop.get("/api/me/sign-ins"));
        assertThat(listed.findValuesAsString("removal")).containsExactly("WAIT", "ALLOWED");
        assertThat(Instant.parse(listed.get(0).get("removableAt").asString())).isAfter(Instant.now());
        assertThat(listed.get(0).get("current").asBoolean()).isTrue();
        assertThat(listed.get(1).get("boardOpen").asBoolean()).as("the phone's board").isTrue();
        assertThat(remove(laptop, way(addedId).getId())).isEqualTo(200);

        assertThat(closes(phoneBoard)).as("the board on the phone").isTrue();
        assertThat(laptopBoard.isConnected()).as("the board on the laptop").isTrue();
        assertThat(isSignedIn(laptop)).isTrue();
        JsonNode phoneNow = status(phone);
        assertThat(phoneNow.get("role").isNull()).isTrue();
        assertThat(phoneNow.get("removedSignIn").get("provider").asString()).isEqualTo("TELEGRAM");
        assertThat(phoneNow.get("removedSignIn").get("byAdmin").asBoolean()).isFalse();
        assertThat(phone.get("/api/me/logins").body()).doesNotContain(phones);
        assertThat(status(new HttpTestClient(port)).get("removedSignIn").isNull()).as("another browser").isTrue();
    }

    @Test
    void theOneInUseSignsThisBrowserOutToo() throws Exception {
        long oldId = uniqueId();
        long addedId = uniqueId();
        add(signedIn(oldId), addedId);
        HttpTestClient laptop = signedIn(oldId);

        assertThat(remove(laptop, way(oldId).getId())).as("the other was added just now").isEqualTo(409);
        addedDaysAgo(oldId, 30);
        addedDaysAgo(addedId, 7);
        assertThat(remove(laptop, way(oldId).getId())).as("just signed in with it").isEqualTo(200);

        assertThat(isSignedIn(laptop)).isFalse();
        assertThat(isSignedIn(signedIn(addedId))).isTrue();
        assertThat(identities.findByUserIdIn(List.of(way(addedId).getUserId()))).hasSize(1);
    }

    @Test
    void anOlderOneIsNotRemovedWithANewerOne() throws Exception {
        long ownersId = uniqueId();
        long theirsId = uniqueId();
        HttpTestClient browser = signedIn(ownersId);
        add(browser, theirsId);

        assertThat(remove(browser, way(ownersId).getId())).isEqualTo(409);

        assertThat(isSignedIn(signedIn(ownersId))).isTrue();
    }

    /**
     * A campaign login made with the way removed works no more on a browser that somebody else has signed in on since,
     * which keeps its logins: its HTTP session is not one signed in with that way.
     */
    @Test
    void aCampaignLoginMadeWithItEndsAlsoOnABrowserSignedInAsSomebodyElseSince() throws Exception {
        long oldId = uniqueId();
        long addedId = uniqueId();
        HttpTestClient other = signedIn(oldId);
        approve(oldId, false);
        add(other, addedId);
        String game = HttpTestClient.json(other.post("/api/sessions", "{\"sessionName\":\"Carried game\"}"))
                .get("participantId").asString();
        assertThat(signIn(other, uniqueId())).as("somebody else, on the same browser").isEqualTo(200);
        assertThat(other.get("/api/me/logins").body()).contains(game);
        StompSession board = connect(other, game);
        HttpTestClient laptop = signedIn(oldId);

        assertThat(remove(laptop, way(addedId).getId())).isEqualTo(200);

        assertThat(closes(board)).as("the board open with that login").isTrue();
        assertThat(isSignedIn(other)).as("somebody else's sign-in").isTrue();
        assertThat(other.get("/api/me/logins").body()).doesNotContain(game);
        other.participant(game);
        assertThat(other.get("/api/me").statusCode()).isEqualTo(401);
    }

    /** A browser that has signed in with another way of the same user since keeps its campaigns when the first goes. */
    @Test
    void theCampaignLoginsGoOnWithTheWayTheUserHasSignedInWithSince() throws Exception {
        long oldId = uniqueId();
        long addedId = uniqueId();
        HttpTestClient laptop = signedIn(oldId);
        approve(oldId, false);
        String game = HttpTestClient.json(laptop.post("/api/sessions", "{\"sessionName\":\"Moved game\"}"))
                .get("participantId").asString();
        add(laptop, addedId);
        addedDaysAgo(oldId, 30);
        addedDaysAgo(addedId, 7);
        HttpTestClient phone = signedIn(oldId);

        assertThat(remove(phone, way(oldId).getId())).isEqualTo(200);

        laptop.participant(game);
        assertThat(laptop.get("/api/me").statusCode()).isEqualTo(200);
    }

    @Test
    void signingInOnceMoreWithAnotherAccountChangesNothing() throws Exception {
        long mineId = uniqueId();
        long mistakenId = uniqueId();
        HttpTestClient browser = signedIn(mineId);
        String me = status(browser).get("userId").asString();
        String again = "/api/auth/link?again=" + way(mineId).getId();

        assertThat(browser.post(again, "{}").statusCode()).isEqualTo(200);
        assertThat(signIn(browser, mistakenId)).isEqualTo(409);

        assertThat(status(browser).get("userId").asString()).isEqualTo(me);
        assertThat(identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(mistakenId))).isEmpty();
        assertThat(browser.post(again, "{}").statusCode()).isEqualTo(200);
        assertThat(signIn(browser, mineId)).isEqualTo(200);
    }

    @Test
    void addingOneThatHasAnAccountOfItsOwnLeavesTheBrowserSignedInAsItWas() throws Exception {
        long mineId = uniqueId();
        long othersId = uniqueId();
        signedIn(othersId);
        HttpTestClient browser = signedIn(mineId);
        String me = status(browser).get("userId").asString();
        assertThat(browser.post("/api/auth/link", "{}").statusCode()).isEqualTo(200);

        HttpResponse<String> status = browser.get("/api/auth/status");
        assertThat(signIn(browser, othersId)).isEqualTo(409);

        assertThat(status.statusCode()).isEqualTo(200);
        assertThat(status(browser).get("userId").asString()).isEqualTo(me);
    }

    @Test
    void onlySoManyAreAddedInADay_andTheBrowserStaysSignedInAsItWas() throws Exception {
        long firstId = uniqueId();
        HttpTestClient browser = signedIn(firstId);
        String me = status(browser).get("userId").asString();
        for (int n = 0; n < 5; n++) {
            long addedId = uniqueId();
            add(browser, addedId);
            identities.delete(way(firstId)); // so there is room for more: those removed since count too
            firstId = addedId;
        }
        long onceMoreId = uniqueId();
        assertThat(browser.post("/api/auth/link", "{}").statusCode()).isEqualTo(200);

        assertThat(signIn(browser, onceMoreId)).isEqualTo(409);

        assertThat(status(browser).get("userId").asString()).isEqualTo(me);
        assertThat(identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(onceMoreId))).isEmpty();
    }

    @Test
    void anAdminRemovesOneForAUser_whoseDeviceIsToldSo() throws Exception {
        long lostId = uniqueId();
        long leftId = uniqueId();
        HttpTestClient device = signedIn(lostId);
        add(signedIn(lostId), leftId);
        UUID user = way(lostId).getUserId();
        long adminId = uniqueId();
        HttpTestClient admin = signedIn(adminId);
        String path = "/api/admin/users/" + user + "/sign-ins";
        assertThat(admin.get(path).statusCode()).as("not an admin yet").isEqualTo(403);
        approve(adminId, true);

        assertThat(HttpTestClient.json(admin.get(path)).findValuesAsString("removal"))
                .containsExactly("ALLOWED", "ALLOWED");
        assertThat(admin.send("DELETE", path + "/" + way(lostId).getId(), "").statusCode()).isEqualTo(200);

        assertThat(status(device).get("removedSignIn").get("byAdmin").asBoolean()).isTrue();
        assertThat(isSignedIn(signedIn(leftId))).isTrue();
        assertThat(admin.send("DELETE", path + "/" + way(leftId).getId(), "").statusCode())
                .as("the last").isEqualTo(409);
    }

    @Test
    void nobodySignedInHasNone() throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        assertThat(browser.get("/api/me/sign-ins").statusCode()).isEqualTo(401);
        browser.xsrf();
        assertThat(remove(browser, UUID.randomUUID())).isEqualTo(401);
    }
}
