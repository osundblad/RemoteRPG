package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.service.LibraryTurns;
import se.eris.rrpg.remoterpg.service.LibraryTurnsProbe;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import tools.jackson.databind.ObjectMapper;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * With the sign-in gate, as production runs: several library pictures download as one archive only for an approved
 * user, one at a time for each user, whichever of their browsers asks; a guest or a pending user downloads one
 * picture at a time.
 */
@SignInRequiredTest
@ExtendWith(OutputCaptureExtension.class)
class LibraryDownloadSignInHttpTests {

    private static final int PICTURES = 20;
    private static final String SAMPLE_PATH = "/api/library/images/download?sample=cow";

    @LocalServerPort
    int port;
    @Autowired
    LibraryImageRepository library;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    LibraryTurns turns;
    @Autowired
    CampaignOrder order;

    private final ObjectMapper json = new ObjectMapper();
    private final List<UUID> pictures = new ArrayList<>();
    private String path;

    @AfterEach
    void deletePictures() {
        library.deleteAllById(pictures);
    }

    @Test
    void aPendingUserOrAGuest_downloadsOnePictureAtATime() throws Exception {
        pictures();
        HttpTestClient pending = new HttpTestClient(port);
        signIn(pending, System.nanoTime(), "Pia");
        long gmId = System.nanoTime();
        HttpTestClient gm = new HttpTestClient(port);
        signIn(gm, gmId, "Gus");
        approve(gmId);
        String code = HttpTestClient.json(gm.post("/api/sessions", "{\"sessionName\":\"Downloads\"}"))
                .get("joinCode").asString();
        HttpTestClient guest = new HttpTestClient(port);
        assertThat(guest.post("/api/sessions/join", "{\"joinCode\":\"" + code + "\",\"displayName\":\"Gil\"}")
                .statusCode()).isEqualTo(200);

        for (HttpTestClient browser : List.of(pending, guest)) {
            assertThat(HttpTestClient.json(browser.get("/api/library")).get("canDownloadSeveral").asBoolean())
                    .isFalse();
            assertThat(status(browser, path)).isEqualTo(403);
            assertThat(status(browser, SAMPLE_PATH)).as("a sample").isEqualTo(403);
            assertThat(browser.get("/api/library/samples/cow").statusCode()).isEqualTo(200);
            assertThat(browser.get("/api/library/images/" + pictures.getFirst()).statusCode()).isEqualTo(200);
        }
        assertThat(HttpTestClient.json(gm.get("/api/library")).get("canDownloadSeveral").asBoolean()).isTrue();
        assertThat(status(gm, SAMPLE_PATH)).as("a sample, for an approved user").isEqualTo(200);
    }

    @Test
    void anApprovedUser_downloadsOneArchiveAtATime_fromAllTheirBrowsers() throws Exception {
        pictures();
        long ullaId = System.nanoTime();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        approve(ullaId);
        HttpTestClient tablet = new HttpTestClient(port);
        signIn(tablet, ullaId, "Ulla");

        try (Socket stalled = new Socket("localhost", port)) {
            stalled.setReceiveBufferSize(4096);
            OutputStream out = stalled.getOutputStream();
            out.write(("GET " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nCookie: "
                    + laptop.cookieHeader() + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.flush();
            InputStream in = stalled.getInputStream();
            assertThat(new String(in.readNBytes(12), StandardCharsets.US_ASCII)).isEqualTo("HTTP/1.1 200");

            assertThat(status(tablet, path)).as("another browser of the same user").isEqualTo(429);
        }
    }

    @Test
    void anArchiveCutOff_asTheUserMayNoLonger_endsWithoutAnAnswerInIt(CapturedOutput output) throws Exception {
        pictures();
        long ullaId = System.nanoTime();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        approve(ullaId);

        byte[] rest;
        try (Socket slow = new Socket()) {
            slow.setReceiveBufferSize(4096);
            slow.connect(new InetSocketAddress("localhost", port));
            slow.getOutputStream().write(("GET " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nCookie: "
                    + browser.cookieHeader() + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            InputStream in = slow.getInputStream();
            assertThat(new String(in.readNBytes(12), StandardCharsets.US_ASCII)).isEqualTo("HTTP/1.1 200");
            set(ullaId, UserStatus.BLOCKED);
            slow.setSoTimeout(30_000);
            rest = in.readAllBytes();
        }

        assertThat(rest.length).as("cut off").isLessThan(PICTURES * 1024 * 1024);
        assertThat(new String(rest, StandardCharsets.ISO_8859_1)).doesNotContain("\"message\"");
        assertThat(output.getAll()).contains("A download of library pictures stopped part-way")
                .doesNotContain("Failure in @ExceptionHandler").doesNotContain("ClientAbortException");
    }

    @Test
    void aChangeThatWaitedForItsTurn_isRefused_whenTheRoleWasTakenAwayMeanwhile() throws Exception {
        UUID picture = library.save(new LibraryImage("map", "image/png", new byte[10], 10, 10, null)).getId();
        pictures.add(picture);
        long abeId = System.nanoTime();
        HttpTestClient admin = new HttpTestClient(port);
        signIn(admin, abeId, "Abe");
        approve(abeId);
        setAdmin(abeId, true);
        String ids = "{\"ids\":[\"" + picture + "\"]}";
        try (ExecutorService other = Executors.newSingleThreadExecutor()) {
            Future<HttpResponse<String>> trashed = new TransactionTemplate(transactions).execute(t -> {
                LibraryTurnsProbe.take(turns);
                Future<HttpResponse<String>> sent = other.submit(() -> admin.post("/api/library/images/trash", ids));
                Waits.until("the trashing to wait for its turn", () -> LibraryTurnsProbe.waiting(turns) > 0);
                assertThat(beside(() -> setAdmin(abeId, false))).succeedsWithin(Duration.ofSeconds(5));
                return sent;
            });
            assertThat(trashed.get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(401);
        }
        assertThat(library.findById(picture).orElseThrow().getTrashedAt()).isNull();
    }

    /**
     * A change to the library waits for no campaign: not for the one its browser is logged in to either, whose turn
     * somebody else has, as everybody else's changes to the library would wait with it.
     */
    @Test
    void aChange_doesNotWaitForTheCampaignItsBrowserIsLoggedInTo() throws Exception {
        UUID picture = library.save(new LibraryImage("map", "image/png", new byte[10], 10, 10, null)).getId();
        pictures.add(picture);
        long adaId = System.nanoTime();
        HttpTestClient admin = new HttpTestClient(port);
        signIn(admin, adaId, "Ada");
        approve(adaId);
        setAdmin(adaId, true);
        UUID campaign = UUID.fromString(HttpTestClient.json(admin.post("/api/sessions",
                "{\"sessionName\":\"Busy\"}")).get("sessionId").asString());
        String ids = "{\"ids\":[\"" + picture + "\"]}";

        try (ExecutorService other = Executors.newSingleThreadExecutor()) {
            order.lock(campaign);
            try {
                assertThat(other.submit(() -> admin.post("/api/library/images/trash", ids).statusCode()))
                        .succeedsWithin(Duration.ofSeconds(5)).isEqualTo(200);
            } finally {
                order.unlock(campaign);
            }
        }
        assertThat(library.findById(picture).orElseThrow().getTrashedAt()).isNotNull();
    }

    /** Runs beside the transaction under way. */
    private static Future<?> beside(Runnable change) {
        FutureTask<Void> task = new FutureTask<>(change, null);
        Thread.ofVirtual().start(task);
        return task;
    }

    private void setAdmin(long telegramId, boolean admin) {
        AppUser user = user(telegramId);
        user.setAdmin(admin);
        users.save(user);
    }

    /** Pictures in the library, all zeros, enough not to fit in the sockets' buffers. */
    private void pictures() {
        for (int i = 0; i < PICTURES; i++) {
            pictures.add(library.save(new LibraryImage("map " + i, "image/png", new byte[1024 * 1024], 10, 10, null))
                    .getId());
        }
        path = "/api/library/images/download?" + String.join("&", pictures.stream().map(id -> "id=" + id).toList());
    }

    private int status(HttpTestClient browser, String path) throws Exception {
        return browser.send(browser.request(path).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    private void signIn(HttpTestClient on, long telegramId, String name) throws Exception {
        HttpResponse<String> started = on.post("/api/auth/telegram/start", "{}");
        assertThat(started.statusCode()).isEqualTo(200);
        Map<String, Object> body = new HashMap<>();
        body.put("nonce", json.readTree(started.body()).get("nonce").asString());
        body.put("result", signedByTelegram("123456:test-secret", Instant.now(), telegramId, name));
        assertThat(on.post("/api/auth/telegram", json.writeValueAsString(body)).statusCode()).isEqualTo(200);
    }

    private void approve(long telegramId) {
        set(telegramId, UserStatus.APPROVED);
    }

    private void set(long telegramId, UserStatus status) {
        AppUser user = user(telegramId);
        user.setStatus(status);
        users.save(user);
    }

    private AppUser user(long telegramId) {
        return identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId))
                .flatMap(identity -> users.findById(identity.getUserId())).orElseThrow();
    }
}
