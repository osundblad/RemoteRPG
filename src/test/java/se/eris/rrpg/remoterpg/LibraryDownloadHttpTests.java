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
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A download of several library pictures is sent as it is written: a player who starts one and reads none of it keeps
 * nothing on the server's disk, and cannot start another until it ends.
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

    @AfterEach
    void deletePictures() {
        library.deleteAllById(pictures);
    }

    @Test
    void aPlayerWhoReadsNothing_keepsNothingOnDisk_andGetsOneDownloadAtATime() throws Exception {
        HttpTestClient gm = new HttpTestClient(port);
        String code = json.readTree(gm.post("/api/sessions",
                "{\"sessionName\":\"Downloads\",\"displayName\":\"GM\"}").body()).get("joinCode").asString();
        HttpTestClient player = new HttpTestClient(port);
        assertThat(player.post("/api/sessions/join", "{\"joinCode\":\"" + code + "\",\"displayName\":\"Eve\"}")
                .statusCode()).isEqualTo(200);
        Random random = new Random(1);
        for (int i = 0; i < PICTURES; i++) {
            byte[] data = new byte[PICTURE_BYTES];
            random.nextBytes(data);
            pictures.add(library.save(new LibraryImage("map " + i, "image/png", data, 10, 10, null)).getId());
        }
        String path = "/api/library/images/download?"
                + pictures.stream().map(id -> "id=" + id).collect(Collectors.joining("&"));
        List<Path> before = archives();

        try (Socket stalled = new Socket("localhost", port)) {
            stalled.setReceiveBufferSize(4096);
            OutputStream out = stalled.getOutputStream();
            out.write(("GET " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nCookie: "
                    + player.cookieHeader() + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.flush();
            assertThat(statusLine(stalled.getInputStream())).isEqualTo("HTTP/1.1 200 ");

            assertThat(player.send(player.request(path).build(), HttpResponse.BodyHandlers.ofString()).statusCode())
                    .as("a second download while the first is under way").isEqualTo(429);
            assertThat(archives()).as("archives kept on the server's disk").isEqualTo(before);
        }

        int status = 0;
        for (int tries = 0; tries < 100 && status != 200; tries++) {
            Thread.sleep(100);
            status = player.send(player.request(path).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
        }
        assertThat(status).as("a download once the first has ended").isEqualTo(200);
    }

    /** The response's status line, read without reading on: what follows stays unread. */
    private static String statusLine(InputStream in) throws IOException {
        StringBuilder line = new StringBuilder();
        for (int c = in.read(); c != -1 && c != '\r' && line.length() < 13; c = in.read()) {
            line.append((char) c);
        }
        return line.toString();
    }

    private static List<Path> archives() throws IOException {
        try (Stream<Path> files = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) {
            return files.filter(p -> p.getFileName().toString().startsWith("rrpg-download-")).sorted().toList();
        }
    }
}
