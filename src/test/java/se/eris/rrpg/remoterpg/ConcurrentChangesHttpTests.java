package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.web.CampaignOrderFilter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.sql.DataSource;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * Requests at the same moment as a change of whose a campaign or a place is: the switch to a campaign from the Game
 * sessions page while its owner changes, and a place's calendar address asked for while a user takes the place over.
 */
@SignInRequiredTest
class ConcurrentChangesHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    DataSource dataSource;
    @Autowired
    JdbcTemplate jdbc;

    private final ObjectMapper json = new ObjectMapper();

    private static long uniqueId() {
        return UniqueIds.next();
    }

    private String start(HttpTestClient on) throws Exception {
        HttpResponse<String> response = on.post("/api/auth/telegram/start", "{}");
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body()).get("nonce").asString();
    }

    private int finish(HttpTestClient on, String nonce, Map<String, Object> signed) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("nonce", nonce);
        body.put("result", signed);
        return on.post("/api/auth/telegram", json.writeValueAsString(body)).statusCode();
    }

    private void signIn(HttpTestClient on, long telegramId, String name) throws Exception {
        assertThat(finish(on, start(on), signedByTelegram("123456:test-secret", Instant.now(), telegramId, name)))
                .isEqualTo(200);
    }

    private AppUser userOf(long telegramId) {
        return identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId))
                .flatMap(identity -> repository.findById(identity.getUserId())).orElseThrow();
    }

    private AppUser status(long telegramId, UserStatus status, boolean admin) {
        AppUser user = userOf(telegramId);
        user.setStatus(status);
        user.setAdmin(admin);
        return repository.save(user);
    }

    private HttpTestClient admin() throws Exception {
        HttpTestClient admin = new HttpTestClient(port);
        long id = uniqueId();
        signIn(admin, id, "Ada");
        status(id, UserStatus.APPROVED, true);
        admin.xsrf();
        return admin;
    }

    private int waitingForLocks() {
        Integer count = jdbc.queryForObject("select count(*) from pg_stat_activity where wait_event_type = 'Lock'"
                + " and datname = current_database()", Integer.class);
        return count == null ? 0 : count;
    }

    private void awaitWaiting(int count) throws InterruptedException {
        long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
        while (waitingForLocks() < count) {
            assertThat(System.nanoTime()).as("%d waiting for the lock", count).isLessThan(until);
            Thread.sleep(10);
        }
    }

    private String calendar(String path) throws Exception {
        HttpResponse<String> calendar = new HttpTestClient(port).get(path);
        assertThat(calendar.statusCode()).isEqualTo(200);
        return calendar.body();
    }

    private static void plan(HttpTestClient gm, String gmLogin) throws Exception {
        String planned = "{\"startsAt\":\"" + Instant.now().plus(Duration.ofDays(2)) + "\",\"minutes\":180,"
                + "\"timeZone\":\"Europe/Stockholm\",\"note\":null,\"post\":false}";
        assertThat(gm.post("/api/me/logins/" + gmLogin + "/schedule/sessions", planned).statusCode()).isEqualTo(200);
    }

    private static <T> CompletableFuture<T> async(Callable<T> work) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return work.call();
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
    }

    /**
     * Whether a request waits for a campaign's turn, before it is handled: here only the switch to a campaign does. The
     * server's request threads are virtual, which Thread.getAllStackTraces leaves out: a thread dump that holds them
     * is read instead (written under target, deleted again).
     */
    private static boolean aRequestWaitsForTheTurn() throws java.io.IOException {
        java.nio.file.Path dump = java.nio.file.Path.of("target", "threads-" + System.nanoTime() + ".json")
                .toAbsolutePath();
        java.lang.management.ManagementFactory.getPlatformMXBean(com.sun.management.HotSpotDiagnosticMXBean.class)
                .dumpThreads(dump.toString(), com.sun.management.HotSpotDiagnosticMXBean.ThreadDumpFormat.JSON);
        try {
            JsonNode threads = new ObjectMapper().readTree(dump.toFile());
            for (JsonNode container : threads.get("threadDump").get("threadContainers")) {
                for (JsonNode thread : container.get("threads")) {
                    String stack = thread.get("stack").toString();
                    if (stack.contains(CampaignOrderFilter.class.getName() + ".doFilterInternal")
                            && stack.contains(CampaignOrder.class.getName() + ".lock")) {
                        return true;
                    }
                }
            }
            return false;
        } finally {
            java.nio.file.Files.deleteIfExists(dump);
        }
    }

    /**
     * Ann owns a campaign, and is a game master of another. She switches to her campaign (All campaigns page) from the
     * tab of her other campaign while an admin gives it to Cora: her switch waits for the campaign's turn and is
     * checked in it, so she is refused, and her browser has no login of Cora's place.
     */
    @Test
    void aSwitchToACampaignComesInOnlyAsTheCallersOwnPlace() throws Exception {
        long annId = uniqueId();
        HttpTestClient ann = new HttpTestClient(port);
        signIn(ann, annId, "Ann");
        status(annId, UserStatus.APPROVED, false);
        JsonNode owned = HttpTestClient.json(ann.post("/api/sessions", "{\"sessionName\":\"Ann's game\"}"));
        String campaign = owned.get("sessionId").asString();
        JsonNode other = HttpTestClient.json(ann.post("/api/sessions", "{\"sessionName\":\"Ann's other game\"}"));
        String otherGm = other.get("participantId").asString();

        long coraId = uniqueId();
        AppUser cora = new AppUser("cora-" + coraId + "@example.com", "Cora", "Cora " + coraId);
        cora.setStatus(UserStatus.APPROVED);
        cora = repository.save(cora);
        UUID coraUser = cora.getId();
        HttpTestClient admin = admin();
        ann.participant(otherGm); // a game master's login, of her other campaign

        CompletableFuture<HttpResponse<String>> giving;
        CompletableFuture<HttpResponse<String>> switching;
        try (Connection lock = dataSource.getConnection()) {
            lock.setAutoCommit(false);
            try (PreparedStatement select = lock.prepareStatement("select id from game_session where id = ?"
                    + " for update")) {
                select.setObject(1, UUID.fromString(campaign));
                select.executeQuery().close();
            }
            giving = async(() -> admin.send("PUT", "/api/admin/sessions/" + campaign + "/owner",
                    "{\"userId\":\"" + coraUser + "\"}"));
            awaitWaiting(1); // the change of owner holds the campaign's turn, writing it
            switching = async(() -> ann.post("/api/admin/sessions/" + campaign + "/enter", ""));
            long until = System.nanoTime() + Duration.ofSeconds(10).toNanos();
            while (!aRequestWaitsForTheTurn()) {
                assertThat(System.nanoTime()).as("the switch waits for the turn")
                        .isLessThan(until);
                Thread.sleep(10);
            }
            lock.rollback();
        }
        assertThat(giving.get(10, TimeUnit.SECONDS).statusCode()).as("the change of owner").isEqualTo(200);
        HttpResponse<String> switched = switching.get(10, TimeUnit.SECONDS);

        UUID coras = jdbc.queryForObject("select id from participant where session_id = ? and user_id = ?",
                UUID.class, UUID.fromString(campaign), cora.getId());
        ann.participant(String.valueOf(coras));
        HttpResponse<String> asCora = ann.get("/api/me");
        assertThat(asCora.statusCode())
                .as("Ann's browser as Cora's place (switch answered %d: %s; /api/me: %s)", switched.statusCode(),
                        switched.body(), asCora.body())
                .isNotEqualTo(200);
        assertThat(switched.statusCode()).as("the switch").isEqualTo(403);
        assertThat(switched.body()).contains("Only the campaign's owner or a superadmin can switch to it");
        assertThat(HttpTestClient.json(ann.get("/api/me/logins")).findValuesAsString("participantId"))
                .as("Ann's browser's logins").doesNotContain(String.valueOf(coras));
    }

    /**
     * The guest's own request for her place's calendar address is let in (her login of a guest's place) and makes the
     * address while Ulla takes the place over (the test's row, held until then, stands for a request at the same
     * moment): whatever it is given shows nothing once the place is Ulla's.
     */
    @ParameterizedTest(name = "the held row committed: {0}")
    @ValueSource(booleans = {false, true})
    void aPlacesAddressAskedForAsAGuestsWhileAUserTakesThePlaceShowsNothingAfterwards(boolean commitHeld)
            throws Exception {
        long ginaId = uniqueId();
        HttpTestClient gina = new HttpTestClient(port);
        signIn(gina, ginaId, "Gina");
        status(ginaId, UserStatus.APPROVED, false);
        JsonNode ginas = HttpTestClient.json(gina.post("/api/sessions", "{\"sessionName\":\"Gina's raced game\"}"));
        String joinCode = ginas.get("joinCode").asString();
        plan(gina, ginas.get("participantId").asString());
        HttpTestClient phone = new HttpTestClient(port);
        JsonNode joined = HttpTestClient.json(phone.post("/api/sessions/join",
                "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Ulla\",\"rejoinKey\":null}"));
        String place = joined.get("participantId").asString();
        String rejoin = "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Ulla\",\"rejoinKey\":\""
                + joined.get("rejoinKey").asString() + "\"}";
        long ullaId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        status(ullaId, UserStatus.APPROVED, false);
        String held = "held" + UUID.randomUUID().toString().replace("-", "");

        CompletableFuture<HttpResponse<String>> asking;
        try (Connection other = dataSource.getConnection()) {
            other.setAutoCommit(false);
            try (PreparedStatement insert = other.prepareStatement("insert into calendar_feed (id, token,"
                    + " participant_id, created_at, times_blocked) values (?, ?, ?, now(), 0)")) {
                insert.setObject(1, UUID.randomUUID());
                insert.setString(2, held);
                insert.setObject(3, UUID.fromString(place));
                insert.executeUpdate();
            }
            asking = async(() -> phone.get("/api/me/logins/" + place + "/calendar-feed"));
            awaitWaiting(1); // let in as the guest's place, and making its address waits for the test's row
            assertThat(HttpTestClient.json(laptop.post("/api/sessions/join", rejoin)).get("participantId")
                    .asString()).as("the place, Ulla's now").isEqualTo(place);
            if (commitHeld) {
                other.commit();
            } else {
                other.rollback();
            }
        }

        HttpResponse<String> answer = asking.get(10, TimeUnit.SECONDS);
        if (answer.statusCode() == 200) {
            assertThat(calendar(HttpTestClient.json(answer).get("path").asString()))
                    .as("the address the racing request was given").doesNotContain("Gina's raced game");
        } else {
            assertThat(answer.statusCode()).isEqualTo(404);
        }
        if (commitHeld) {
            assertThat(calendar("/api/calendar.ics?key=" + held)).as("the guest's, made at the same moment")
                    .doesNotContain("Gina's raced game");
        }
    }
}
