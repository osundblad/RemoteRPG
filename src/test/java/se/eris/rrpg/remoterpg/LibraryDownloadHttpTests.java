package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.domain.LibraryImage;
import se.eris.rrpg.remoterpg.repository.LibraryImageRepository;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.hamcrest.Matchers.equalTo;

/**
 * A download of several library pictures is sent as it is written: a player who starts one and reads none of it keeps
 * nothing on the server's disk, and their browser cannot start another until it ends, whichever of its campaign logins
 * asks (that it stops once its login no longer counts: {@link BodyArrivedCheckHttpTests}).
 */
@ApplicationTest
class LibraryDownloadHttpTests {

    /** Pictures enough that the archive does not fit in the sockets' buffers, so the server waits for the reader. */
    private static final int PICTURES = 20;
    private static final int PICTURE_BYTES = 1024 * 1024;

    @LocalServerPort
    int port;
    @Autowired
    LibraryImageRepository library;

    private final ObjectMapper json = new ObjectMapper();
    private final List<UUID> pictures = new ArrayList<>();
    private String path;
    private String code;

    @AfterEach
    void deletePictures() {
        library.deleteAllById(pictures);
    }

    @Test
    void aPlayerWhoReadsNothing_keepsNothingOnDisk_andTheirBrowserGetsOneDownloadAtATime() throws Exception {
        HttpTestClient player = campaignWithPictures();
        String first = join(player, "Eve");
        String second = join(player, "Eve again");
        List<Path> before = files();

        try (Socket stalled = startDownload(player, first)) {
            assertThat(statusLine(stalled.getInputStream())).isEqualTo("HTTP/1.1 200 ");

            player.participant(first);
            assertThat(status(player)).as("a second download while the first is under way").isEqualTo(429);
            player.participant(second);
            assertThat(status(player)).as("one by another login of the same browser").isEqualTo(429);
            assertThat(files()).as("files kept on the server's disk").isEqualTo(before);
        }

        await("a download once the first has ended").atMost(Duration.ofSeconds(10))
                .until(() -> status(player), equalTo(200));
    }

    /** HEAD would read every picture from the database to send none of them. */
    @Test
    void head_isRefused() throws Exception {
        HttpTestClient player = campaignWithPictures();
        player.participant(join(player, "Eve"));

        HttpResponse<Void> head = player.send(player.request(path)
                .method("HEAD", HttpRequest.BodyPublishers.noBody()).build(),
                HttpResponse.BodyHandlers.discarding());

        assertThat(head.statusCode()).isEqualTo(405);
        assertThat(head.headers().firstValue("Allow")).hasValue("GET");
        assertThat(status(player)).as("GET still downloads").isEqualTo(200);
    }

    /** A campaign with a player's browser in it (not yet joined) and the library's pictures to download. */
    private HttpTestClient campaignWithPictures() throws Exception {
        HttpTestClient gm = new HttpTestClient(port);
        code = json.readTree(gm.post("/api/sessions", "{\"sessionName\":\"Downloads\",\"displayName\":\"GM\"}")
                .body()).get("joinCode").asString();
        for (int i = 0; i < PICTURES; i++) {
            pictures.add(library.save(new LibraryImage("map " + i, "image/png", new byte[PICTURE_BYTES], 10, 10,
                    null)).getId());
        }
        path = "/api/library/images/download?" + pictures.stream().map(id -> "id=" + id)
                .collect(Collectors.joining("&"));
        return new HttpTestClient(port);
    }

    /** Joins the campaign in the browser under the name: the new campaign login's participant id. */
    private String join(HttpTestClient browser, String name) throws Exception {
        browser.participant(null);
        HttpResponse<String> joined = browser.post("/api/sessions/join",
                "{\"joinCode\":\"" + code + "\",\"displayName\":\"" + name + "\"}");
        assertThat(joined.statusCode()).isEqualTo(200);
        return json.readTree(joined.body()).get("participantId").asString();
    }

    /** Starts the browser's download as the login, on a connection of its own that reads only what it is asked to. */
    private Socket startDownload(HttpTestClient browser, String participant) throws IOException {
        Socket socket = new Socket("localhost", port);
        socket.setReceiveBufferSize(4096);
        OutputStream out = socket.getOutputStream();
        out.write(("GET " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nX-Participant-Id: " + participant
                + "\r\nCookie: " + browser.cookieHeader() + "\r\nConnection: close\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        out.flush();
        return socket;
    }

    private int status(HttpTestClient browser) throws Exception {
        return browser.send(browser.request(path).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    /** The response's status line, read without reading on: what follows stays unread. */
    private static String statusLine(InputStream in) throws IOException {
        StringBuilder line = new StringBuilder();
        for (int c = in.read(); c != -1 && c != '\r' && line.length() < 13; c = in.read()) {
            line.append((char) c);
        }
        return line.toString();
    }

    /**
     * The files in the temporary folder, whatever they are named: the tests' own (see {@code TestTemporaryFolder}),
     * which only this server writes in.
     */
    private static List<Path> files() throws IOException {
        try (Stream<Path> files = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) {
            return files.sorted().toList();
        }
    }
}
