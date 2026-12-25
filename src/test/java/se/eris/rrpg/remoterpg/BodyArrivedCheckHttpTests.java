package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.web.RequestsUnderWay;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.InputStream;
import java.io.OutputStream;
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
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.security.TelegramLoginTests.signedByTelegram;

/**
 * A request is handled as it counts once its body has arrived, not only as it counted when it came in: its body may
 * come long after (here its last byte is held back), and a block, a takeover of the place or a change of role in the
 * meantime reaches it.
 */
@SignInRequiredTest
class BodyArrivedCheckHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    AppUserRepository repository;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    PlayState state;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    LibraryImageRepository libraryImages;
    @Autowired
    RequestsUnderWay underWay;

    private final ObjectMapper json = new ObjectMapper();

    private static long uniqueId() {
        return TelegramIds.next();
    }

    private void signIn(HttpTestClient on, long telegramId, String name) throws Exception {
        HttpResponse<String> started = on.post("/api/auth/telegram/start", "{}");
        assertThat(started.statusCode()).isEqualTo(200);
        Map<String, Object> body = new HashMap<>();
        body.put("nonce", json.readTree(started.body()).get("nonce").asString());
        body.put("result", signedByTelegram("123456:test-secret", Instant.now(), telegramId, name));
        assertThat(on.post("/api/auth/telegram", json.writeValueAsString(body)).statusCode()).isEqualTo(200);
    }

    private AppUser approve(long telegramId, boolean admin) {
        AppUser user = userOf(telegramId);
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(admin);
        return repository.save(user);
    }

    private HttpTestClient admin() throws Exception {
        HttpTestClient admin = new HttpTestClient(port);
        long id = uniqueId();
        signIn(admin, id, "Ada");
        approve(id, true);
        admin.xsrf();
        return admin;
    }

    private static void setStatus(HttpTestClient admin, UUID userId, UserStatus status) throws Exception {
        assertThat(admin.send("PATCH", "/api/admin/users/" + userId, "{\"status\":\"" + status + "\"}")
                .statusCode()).isEqualTo(200);
    }

    private static void block(HttpTestClient admin, UUID userId) throws Exception {
        setStatus(admin, userId, UserStatus.BLOCKED);
    }

    private AppUser userOf(long telegramId) {
        return identities.findByProviderAndSubject(SignInProvider.TELEGRAM, String.valueOf(telegramId))
                .flatMap(identity -> repository.findById(identity.getUserId())).orElseThrow();
    }

    private int campaignsNamed(String name) {
        return jdbc.queryForObject("select count(*) from game_session where name = ?", Integer.class, name);
    }

    private String nameOf(String campaign) {
        return jdbc.queryForObject("select name from game_session where id = ?", String.class,
                UUID.fromString(campaign));
    }

    /**
     * Starts a request as the browser (as the campaign login of {@code participant}, if not null) and sends all of its
     * body but the last {@code heldBack} bytes, then waits until the server has read those: the filters have let it in,
     * and it waits for the rest.
     */
    private Socket held(HttpTestClient browser, String participant, String method, String path, String type,
                        byte[] body, int heldBack) throws Exception {
        Socket socket = open(browser, browser.xsrf(), participant, method, path, type, body, heldBack);
        underWay.awaitRead(path, body.length - heldBack, 1);
        return socket;
    }

    /** Starts the request as {@link #held} does, with the CSRF token given, and waits for nothing. */
    private Socket open(HttpTestClient browser, String xsrf, String participant, String method, String path,
                        String type, byte[] body, int heldBack) throws Exception {
        Socket socket = new Socket("localhost", port);
        socket.setSoTimeout(30_000);
        String head = method + " " + path + " HTTP/1.1\r\n"
                + "Host: localhost:" + port + "\r\n"
                + "Cookie: " + browser.cookieHeader() + "\r\n"
                + "X-XSRF-TOKEN: " + xsrf + "\r\n"
                + (participant == null ? "" : "X-Participant-Id: " + participant + "\r\n")
                + (type == null ? "" : "Content-Type: " + type + "\r\n")
                + "Content-Length: " + body.length + "\r\n"
                + "Connection: close\r\n\r\n";
        OutputStream out = socket.getOutputStream();
        out.write(head.getBytes(StandardCharsets.US_ASCII));
        out.write(body, 0, body.length - heldBack);
        out.flush();
        return socket;
    }

    private Socket held(HttpTestClient browser, String participant, String method, String path, String body)
            throws Exception {
        return held(browser, participant, method, path, "application/json", body.getBytes(StandardCharsets.UTF_8), 1);
    }

    /** Sends the rest of the held request's body, its last {@code heldBack} bytes; its answer's status. */
    private static int finish(Socket socket, byte[] body, int heldBack) throws Exception {
        try (socket) {
            OutputStream out = socket.getOutputStream();
            out.write(body, body.length - heldBack, heldBack);
            out.flush();
            return status(socket);
        }
    }

    /** The status of the request's answer, once it comes. */
    private static int status(Socket socket) throws Exception {
        InputStream in = socket.getInputStream();
        String response = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        return Integer.parseInt(response.substring("HTTP/1.1 ".length(), "HTTP/1.1 ".length() + 3));
    }

    private static int finish(Socket socket, String body) throws Exception {
        return finish(socket, body.getBytes(StandardCharsets.UTF_8), 1);
    }

    /** Ulla's campaign: her browser holds its GM login, and is signed in as Vera now (another account of its own). */
    private record Game(HttpTestClient browser, UUID ulla, String campaign, String gm, String joinCode) {
    }

    private Game game() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        JsonNode created = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"));
        signIn(browser, uniqueId(), "Vera");
        return new Game(browser, ulla, created.get("sessionId").asString(), created.get("participantId").asString(),
                created.get("joinCode").asString());
    }

    @Test
    void aChangeWhoseBodyArrivesLateIsMadeWhenNothingChangedMeanwhile() throws Exception {
        Game game = game();
        String body = "{\"name\":\"Renamed\"}";
        Socket request = held(game.browser(), game.gm(), "PUT", "/api/sessions/" + game.campaign() + "/name", body);

        assertThat(finish(request, body)).isEqualTo(200);
        assertThat(nameOf(game.campaign())).isEqualTo("Renamed");
    }

    @Test
    void aChangeIsNotMadeOnceItsUserHasBeenBlocked() throws Exception {
        Game game = game();
        HttpTestClient admin = admin();
        String body = "{\"name\":\"Renamed\"}";
        Socket request = held(game.browser(), game.gm(), "PUT", "/api/sessions/" + game.campaign() + "/name", body);

        block(admin, game.ulla());

        assertThat(finish(request, body)).isEqualTo(401);
        assertThat(nameOf(game.campaign())).isEqualTo("Ulla's game");
    }

    /**
     * As above, the body held for longer than the server takes to read what was sent: what was let in a while ago is
     * checked as closely as what was let in a moment ago.
     */
    @Test
    void aChangeHeldForAWhileIsNotMadeOnceItsUserHasBeenBlocked() throws Exception {
        Game game = game();
        HttpTestClient admin = admin();
        String body = "{\"name\":\"Renamed\"}";
        Socket request = held(game.browser(), game.gm(), "PUT", "/api/sessions/" + game.campaign() + "/name", body);
        Thread.sleep(1500);

        block(admin, game.ulla());

        assertThat(finish(request, body)).isEqualTo(401);
        assertThat(nameOf(game.campaign())).isEqualTo("Ulla's game");
    }

    /** A guest's login of a place a signed-in user has taken over since (joining with its rejoin key) counts no more. */
    @Test
    void aChangeIsNotMadeOnceThePlaceIsSomebodyElses() throws Exception {
        Game game = game();
        HttpTestClient phone = new HttpTestClient(port);
        JsonNode joined = HttpTestClient.json(phone.post("/api/sessions/join", "{\"joinCode\":\"" + game.joinCode()
                + "\",\"displayName\":\"Gus\",\"rejoinKey\":null}"));
        String place = joined.get("participantId").asString();
        String path = "/api/sessions/" + game.campaign() + "/participants/" + place + "/rejoin-key";
        Socket request = held(phone, place, "POST", path, "{}");

        long gusId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, gusId, "Gus");
        approve(gusId, false);
        assertThat(HttpTestClient.json(laptop.post("/api/sessions/join", "{\"joinCode\":\"" + game.joinCode()
                + "\",\"displayName\":\"Gus\",\"rejoinKey\":\"" + joined.get("rejoinKey").asString() + "\"}"))
                .get("participantId").asString()).as("the place, Gus's now").isEqualTo(place);

        assertThat(finish(request, "{}")).isEqualTo(401);
    }

    /** A game master made a player meanwhile changes nothing as one. */
    @Test
    void aChangeIsNotMadeOnceTheRoleItWasLetInWithIsGone() throws Exception {
        Game game = game();
        long carlId = uniqueId();
        HttpTestClient carl = new HttpTestClient(port);
        signIn(carl, carlId, "Carl");
        approve(carlId, false);
        String carls = HttpTestClient.json(carl.post("/api/sessions/join", "{\"joinCode\":\"" + game.joinCode()
                + "\",\"displayName\":\"Carl\"}")).get("participantId").asString();
        setRole(game.campaign(), carls, Role.GM);
        String body = "{\"name\":\"Carl's now\"}";
        Socket request = held(carl, carls, "PUT", "/api/sessions/" + game.campaign() + "/name", body);

        setRole(game.campaign(), carls, Role.PLAYER);

        assertThat(finish(request, body)).isEqualTo(401);
        assertThat(nameOf(game.campaign())).isEqualTo("Ulla's game");
    }

    private void setRole(String campaign, String participant, Role role) {
        state.inCampaignTurn(UUID.fromString(campaign), () -> {
            Participant member = participants.findById(UUID.fromString(participant)).orElseThrow();
            member.setRole(role);
            return participants.save(member);
        }, _ -> {
        });
    }

    /** A request of the sign-in alone, whose body is read for its handler, not before. */
    @Test
    void aRequestOfASignInIsNotMadeOnceItsUserHasBeenBlocked() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        HttpTestClient admin = admin();
        String name = "Made late " + uniqueId();
        String body = "{\"sessionName\":\"" + name + "\"}";
        Socket request = held(browser, null, "POST", "/api/sessions", body);

        block(admin, ulla);

        assertThat(finish(request, body)).isEqualTo(401);
        assertThat(campaignsNamed(name)).isZero();
    }

    /** A request held open is not made once its browser has signed out meanwhile, though it holds a copy of the sign-in. */
    @Test
    void aRequestOfASignInIsNotMadeOnceItsBrowserHasSignedOut() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        approve(ullaId, false);
        String name = "Made late " + uniqueId();
        String body = "{\"sessionName\":\"" + name + "\"}";
        Socket request = held(browser, null, "POST", "/api/sessions", body);

        assertThat(browser.post("/api/auth/sign-out", "").statusCode()).isEqualTo(200);

        assertThat(finish(request, body)).isEqualTo(401);
        assertThat(campaignsNamed(name)).isZero();
    }

    /**
     * A download of several library pictures, sent as it is written for as long as its reader takes, sends no picture
     * more once its browser has signed out (or its user has been blocked, as {@link #held} requests are not made).
     */
    @Test
    void aDownloadOfLibraryPicturesStopsOnceItsBrowserHasSignedOut() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        approve(ullaId, false);
        List<UUID> pictures = new ArrayList<>();
        try {
            for (int i = 0; i < 20; i++) {
                pictures.add(libraryImages.save(new LibraryImage("map " + i, "image/png", new byte[1024 * 1024],
                        10, 10, null)).getId());
            }
            String path = "/api/library/images/download?" + String.join("&",
                    pictures.stream().map(id -> "id=" + id).toList());
            try (Socket download = new Socket("localhost", port)) {
                // Small, so that the pictures do not fit in it, but not very small: what the server had sent is read
                // below, and Linux sends it to a buffer of 4 KB so slowly that it took 40 s.
                download.setReceiveBufferSize(64 * 1024);
                download.setSoTimeout(30_000);
                OutputStream out = download.getOutputStream();
                out.write(("GET " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nCookie: "
                        + browser.cookieHeader() + "\r\nConnection: close\r\n\r\n")
                        .getBytes(StandardCharsets.US_ASCII));
                out.flush();
                InputStream in = download.getInputStream();
                assertThat(new String(in.readNBytes(12), StandardCharsets.US_ASCII)).isEqualTo("HTTP/1.1 200");

                assertThat(browser.post("/api/auth/sign-out", "").statusCode()).isEqualTo(200);

                byte[] received = in.readAllBytes();
                assertThat(zipEntries(received)).as("pictures sent").isLessThan(pictures.size());
                assertThat(new String(received, received.length - 5, 5, StandardCharsets.US_ASCII))
                        .as("the end of a whole answer, which the browser would take for the archive's")
                        .isNotEqualTo("0\r\n\r\n");
            }
        } finally {
            libraryImages.deleteAllById(pictures);
        }
    }

    /** How many entries of a ZIP archive the bytes begin (its pictures all zeros, nothing else looks like one). */
    private static int zipEntries(byte[] received) {
        int found = 0;
        for (int i = 0; i + 4 <= received.length; i++) {
            if (received[i] == 'P' && received[i + 1] == 'K' && received[i + 2] == 3 && received[i + 3] == 4) {
                found++;
            }
        }
        return found;
    }

    /** A user who is no longer approved meanwhile does nothing they were let in to do as one. */
    @Test
    void aRequestOfASignInIsNotMadeOnceItsUserIsNoLongerWhatTheyWere() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        HttpTestClient admin = admin();
        String name = "Made late " + uniqueId();
        String body = "{\"sessionName\":\"" + name + "\"}";
        Socket request = held(browser, null, "POST", "/api/sessions", body);

        setStatus(admin, ulla, UserStatus.PENDING);

        assertThat(finish(request, body)).isEqualTo(401);
        assertThat(campaignsNamed(name)).isZero();
    }

    /**
     * A way to sign in that is somebody else's meanwhile, as one added to a user's account is once the user has been
     * blocked: a request made with it is not made as either.
     */
    @Test
    void aRequestOfAWayToSignInThatIsSomebodyElsesNowIsNotMade() throws Exception {
        long ullaId = uniqueId();
        long addedId = uniqueId();
        HttpTestClient laptop = new HttpTestClient(port);
        signIn(laptop, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        assertThat(laptop.post("/api/auth/link", "{}").statusCode()).isEqualTo(200);
        signIn(laptop, addedId, "Added");
        HttpTestClient admin = admin();
        String name = "Made late " + uniqueId();
        String body = "{\"sessionName\":\"" + name + "\"}";
        Socket request = held(laptop, null, "POST", "/api/sessions", body);

        block(admin, ulla);
        setStatus(admin, ulla, UserStatus.APPROVED);
        signIn(new HttpTestClient(port), addedId, "Added");
        assertThat(approve(addedId, false).getId()).as("the way's user now").isNotEqualTo(ulla);

        assertThat(finish(request, body)).isEqualTo(401);
        assertThat(campaignsNamed(name)).isZero();
    }

    /** A body of a type a form's starts with, which the servlet container does not read for fields, still counts. */
    @ParameterizedTest
    @CsvSource({
            "/api/sessions?late=1, application/x-www-form-urlencoded+json",
            "/api/sessions, Application/X-WWW-Form-Urlencoded+json"})
    void aRequestOfASignInWithABodyOfAnyTypeIsNotMadeOnceItsUserHasBeenBlocked(String path, String type)
            throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        HttpTestClient admin = admin();
        String name = "Made late " + uniqueId();
        byte[] body = ("{\"sessionName\":\"" + name + "\"}").getBytes(StandardCharsets.UTF_8);
        Socket request = held(browser, null, "POST", path, type, body, 1);

        block(admin, ulla);

        assertThat(finish(request, body, 1)).isEqualTo(401);
        assertThat(campaignsNamed(name)).isZero();
    }

    /**
     * A form is read for its fields once the handler asks for one, long after the request was let in, whatever
     * parameters its type has: the servlet container takes the type up to them, also ones Spring cannot parse (an
     * {@code @} in a value, an empty value). Entering a campaign is not made once its user has been blocked.
     */
    @ParameterizedTest
    @ValueSource(strings = {"application/x-www-form-urlencoded", "application/x-www-form-urlencoded; x=@",
            "Application/X-WWW-Form-Urlencoded; v="})
    void aFormWithParametersOfAnySortIsNotTakenOnceItsUserHasBeenBlocked(String type) throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        UUID ulla = approve(ullaId, false).getId();
        String gm = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"))
                .get("participantId").asString();
        HttpTestClient admin = admin();
        byte[] body = "asPlayer=false".getBytes(StandardCharsets.US_ASCII);
        Socket request = held(browser, null, "POST", "/api/me/logins/" + gm, type, body, 1);

        block(admin, ulla);

        assertThat(finish(request, body, 1)).isEqualTo(401);
    }

    /**
     * A form that does not say how large it is (sent in chunks) is refused, also where no sign-in is needed: the
     * servlet container would read it past the limit on bodies there.
     */
    @Test
    void aFormThatDoesNotSayHowLargeItIsIsRefused() throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        String xsrf = browser.xsrf();
        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(30_000);
            String sent = "POST /api/sessions/join HTTP/1.1\r\n"
                    + "Host: localhost:" + port + "\r\n"
                    + "Cookie: " + browser.cookieHeader() + "\r\n"
                    + "X-XSRF-TOKEN: " + xsrf + "\r\n"
                    + "Content-Type: application/x-www-form-urlencoded\r\n"
                    + "Transfer-Encoding: chunked\r\n"
                    + "Connection: close\r\n\r\n"
                    + "8\r\njoinCode\r\n0\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(sent.getBytes(StandardCharsets.US_ASCII));
            out.flush();
            assertThat(status(socket)).isEqualTo(411);
        }
    }

    /** A form with no body, which says neither how large it is nor that it comes in chunks, is taken. */
    @Test
    void aFormWithNoBodyIsTaken() throws Exception {
        long ullaId = uniqueId();
        HttpTestClient browser = new HttpTestClient(port);
        signIn(browser, ullaId, "Ulla");
        approve(ullaId, false);
        String gm = HttpTestClient.json(browser.post("/api/sessions", "{\"sessionName\":\"Ulla's game\"}"))
                .get("participantId").asString();
        String xsrf = browser.xsrf();
        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(30_000);
            String sent = "POST /api/me/logins/" + gm + "?asPlayer=true HTTP/1.1\r\n"
                    + "Host: localhost:" + port + "\r\n"
                    + "Cookie: " + browser.cookieHeader() + "\r\n"
                    + "X-XSRF-TOKEN: " + xsrf + "\r\n"
                    + "Content-Type: application/x-www-form-urlencoded\r\n"
                    + "Connection: close\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(sent.getBytes(StandardCharsets.US_ASCII));
            out.flush();
            assertThat(status(socket)).isEqualTo(200);
        }
    }

    /** An admin who is one no more changes no user, whatever type the change's body is sent as. */
    @ParameterizedTest
    @ValueSource(strings = {"application/json", "application/x-www-form-urlencoded+json"})
    void anAdminWhoIsOneNoMoreChangesNoUser(String type) throws Exception {
        long adaId = uniqueId();
        HttpTestClient ada = new HttpTestClient(port);
        signIn(ada, adaId, "Ada");
        approve(adaId, true);
        long peteId = uniqueId();
        signIn(new HttpTestClient(port), peteId, "Pete");
        UUID pete = userOf(peteId).getId();
        byte[] body = "{\"status\":\"APPROVED\"}".getBytes(StandardCharsets.UTF_8);
        Socket request = held(ada, null, "PATCH", "/api/admin/users/" + pete, type, body, 1);

        AppUser unmade = userOf(adaId);
        unmade.setAdmin(false);
        repository.save(unmade);

        assertThat(finish(request, body, 1)).isEqualTo(401);
        assertThat(repository.findById(pete).orElseThrow().getStatus()).isEqualTo(UserStatus.PENDING);
    }

    /**
     * A request that waits for one of its caller's others to end (16 at once at most) counts as it does once it is
     * handled: an admin who is one no more while it waits deletes no account.
     */
    @Test
    void aRequestThatWaitedForTheCallersOthersCountsAsItDoesOnceHandled() throws Exception {
        long adaId = uniqueId();
        HttpTestClient ada = new HttpTestClient(port);
        signIn(ada, adaId, "Ada");
        approve(adaId, true);
        long vicId = uniqueId();
        signIn(new HttpTestClient(port), vicId, "Vic");
        UUID vic = userOf(vicId).getId();
        String xsrf = ada.xsrf();
        byte[] rename = "{\"displayName\":\"Ada Held\"}".getBytes(StandardCharsets.UTF_8);
        List<Socket> others = new ArrayList<>();
        try {
            for (int i = 0; i < 16; i++) {
                others.add(open(ada, xsrf, null, "PUT", "/api/me/display-name", "application/json", rename, 1));
            }
            underWay.awaitRead("/api/me/display-name", rename.length - 1, 16);
            Socket delete = open(ada, xsrf, null, "DELETE", "/api/admin/users/" + vic, null, new byte[0], 0);
            underWay.awaitWaiting(1);

            AppUser unmade = userOf(adaId);
            unmade.setAdmin(false);
            repository.save(unmade);
            finish(others.removeFirst(), rename, 1);

            try (delete) {
                assertThat(status(delete)).isEqualTo(401);
            }
            assertThat(repository.findById(vic)).as("Vic's account").isPresent();
        } finally {
            for (Socket other : others) {
                other.close();
            }
        }
    }

    /** A role gained meanwhile changes nothing: the request is made with the roles it was let in with. */
    @Test
    void aRequestOfASignInIsMadeWhenItsUserGainedARoleMeanwhile() throws Exception {
        long peteId = uniqueId();
        HttpTestClient pete = new HttpTestClient(port);
        signIn(pete, peteId, "Pete");
        HttpTestClient admin = admin();
        String name = "Pete " + (uniqueId() % 1_000_000);
        String body = "{\"displayName\":\"" + name + "\"}";
        Socket request = held(pete, null, "PUT", "/api/me/display-name", body);

        setStatus(admin, userOf(peteId).getId(), UserStatus.APPROVED);

        assertThat(finish(request, body)).isEqualTo(200);
        assertThat(userOf(peteId).getDisplayName()).isEqualTo(name);
    }

    /** A player made a game master meanwhile still makes the change they asked for as a player. */
    @Test
    void aChangeIsMadeWhenTheRoleItWasLetInWithGrewMeanwhile() throws Exception {
        Game game = game();
        long carlId = uniqueId();
        HttpTestClient carl = new HttpTestClient(port);
        signIn(carl, carlId, "Carl");
        approve(carlId, false);
        String carls = HttpTestClient.json(carl.post("/api/sessions/join", "{\"joinCode\":\"" + game.joinCode()
                + "\",\"displayName\":\"Carl\"}")).get("participantId").asString();
        Socket request = held(carl, carls, "POST",
                "/api/sessions/" + game.campaign() + "/participants/" + carls + "/rejoin-key", "{}");

        setRole(game.campaign(), carls, Role.GM);

        assertThat(finish(request, "{}")).isEqualTo(200);
    }

    /** A multipart type folded onto a second line (an obsolete header form) is a bad request, not a server error. */
    @ParameterizedTest
    @ValueSource(strings = {"multipart/form-data;\r\n boundary=", "multipart/form-data;\r\n\tboundary=",
            "multipart/form-data\r\n ; boundary=", "\r\n multipart/form-data; boundary=",
            "multipart/form-data; boundary=\r\n "})
    void anUploadWhoseTypeIsFoldedOntoASecondLineIsABadRequest(String folded) throws Exception {
        Game game = game();
        String boundary = "b" + uniqueId();
        byte[] body = ("--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"file\"; filename=\"folded.png\"\r\n"
                + "Content-Type: image/png\r\n\r\n"
                + "not really a picture\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8);
        Socket request = open(game.browser(), game.browser().xsrf(), game.gm(), "POST",
                "/api/sessions/" + game.campaign() + "/images", folded + boundary,
                body, 0);

        try (request) {
            assertThat(status(request)).isEqualTo(400);
        }
    }

    /**
     * An upload, which Spring reads whole before its handler is chosen. Its file's last byte and the end of the body
     * are held back: the parts are read once the last one ends.
     */
    @Test
    void anUploadIsNotTakenOnceItsUserHasBeenBlocked() throws Exception {
        Game game = game();
        HttpTestClient admin = admin();
        String boundary = "b" + uniqueId();
        String end = "\r\n--" + boundary + "--\r\n";
        byte[] body = ("--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"file\"; filename=\"late.png\"\r\n"
                + "Content-Type: image/png\r\n\r\n"
                + "not really a picture" + end).getBytes(StandardCharsets.UTF_8);
        int heldBack = end.length() + 1;
        Socket request = held(game.browser(), game.gm(), "POST", "/api/sessions/" + game.campaign() + "/images",
                "multipart/form-data; boundary=" + boundary, body, heldBack);

        block(admin, game.ulla());

        assertThat(finish(request, body, heldBack)).isEqualTo(401);
        assertThat(CompletableFuture.runAsync(() -> state.inCampaignTurn(UUID.fromString(game.campaign()), () -> null,
                _ -> {
                }))).as("the campaign's turn, given back").succeedsWithin(Duration.ofSeconds(10));
    }
}
