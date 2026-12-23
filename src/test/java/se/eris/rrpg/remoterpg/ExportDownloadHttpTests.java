package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.scheduling.config.FixedDelayTask;
import org.springframework.scheduling.config.ScheduledTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import se.eris.rrpg.remoterpg.domain.ImageData;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.web.ExportDownloads;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A campaign's archive is written into a file on the server's disk before it is sent: a browser that starts one and
 * reads none of it keeps that one file there, and cannot start another until it ends, so it cannot fill the disk.
 */
@ApplicationTest
class ExportDownloadHttpTests {

    /** Pictures enough that the archive does not fit in the sockets' buffers, so the server waits for the reader. */
    private static final int PICTURES = 20;
    private static final int PICTURE_BYTES = 1024 * 1024;

    @LocalServerPort
    int port;
    @Autowired
    StoredImageRepository images;
    @Autowired
    ImageDataRepository imageData;
    @Autowired
    ScheduledTaskHolder scheduled;

    private final List<StoredImage> saved = new ArrayList<>();

    @AfterEach
    void deletePictures() {
        images.deleteAll(saved);
        imageData.deleteAllById(saved.stream().map(StoredImage::getDataId).toList());
    }

    @Test
    void aGameMasterWhoReadsNothing_keepsOneArchiveOnDisk_andGetsOneAtATime() throws Exception {
        HttpTestClient gm = new HttpTestClient(port);
        UUID campaign = UUID.fromString(HttpTestClient.json(gm.post("/api/sessions",
                "{\"sessionName\":\"Exported\",\"displayName\":\"GM\"}")).get("sessionId").asString());
        pictures(campaign);
        String path = "/api/admin/sessions/" + campaign + "/export";
        List<Path> before = archives();
        Path stalledArchive;

        try (Socket stalled = startDownload(gm, path)) {
            assertThat(statusLine(stalled.getInputStream())).isEqualTo("HTTP/1.1 200 ");

            assertThat(status(gm, path)).as("a second archive while the first is under way").isEqualTo(429);
            assertThat(status(gm, path)).as("and a third").isEqualTo(429);
            List<Path> kept = archivesSince(before);
            assertThat(kept).as("archives kept on the server's disk").hasSize(1);
            stalledArchive = kept.getFirst();
        }

        int status = 0;
        for (int tries = 0; tries < 100 && status != 200; tries++) {
            Thread.sleep(100);
            status = status(gm, path);
        }
        assertThat(status).as("an archive once the first has ended").isEqualTo(200);
        // The broken-off archive is deleted before its caller may start another, so it is gone by now.
        assertThat(archives()).as("the broken-off archive").doesNotContain(stalledArchive);
        // The server deletes the last one once it has sent its last byte, which the browser may have read a moment
        // before: give it that moment.
        List<Path> left = archivesSince(before);
        for (int tries = 0; tries < 50 && !left.isEmpty(); tries++) {
            Thread.sleep(100);
            left = archivesSince(before);
        }
        assertThat(left).as("archives left on the server's disk").isEmpty();
    }

    @Test
    void archivesLeftBehindAreLookedForEveryHour() {
        assertThat(scheduled.getScheduledTasks()).filteredOn(task -> task.toString()
                        .equals(ExportDownloads.class.getName() + ".deleteLeftBehind"))
                .singleElement().extracting(ScheduledTask::getTask)
                .isInstanceOfSatisfying(FixedDelayTask.class, task ->
                        assertThat(task.getIntervalDuration()).isEqualTo(Duration.ofHours(1)));
    }

    /** Pictures of random bytes in the campaign, which the archive cannot make smaller. */
    private void pictures(UUID campaign) throws NoSuchAlgorithmException {
        Random random = new Random(4711);
        for (int i = 0; i < PICTURES; i++) {
            byte[] bytes = new byte[PICTURE_BYTES];
            random.nextBytes(bytes);
            ImageData data = imageData.save(new ImageData(campaign, bytes,
                    MessageDigest.getInstance("SHA-256").digest(bytes)));
            StoredImage image = new StoredImage(campaign, "map " + i, ImageType.BACKGROUND, "image/png");
            image.setDataId(data.getId());
            saved.add(images.save(image));
        }
    }

    /** Starts the browser's download, on a connection of its own that reads only what it is asked to. */
    private Socket startDownload(HttpTestClient browser, String path) throws IOException {
        Socket socket = new Socket("localhost", port);
        socket.setReceiveBufferSize(4096);
        OutputStream out = socket.getOutputStream();
        out.write(("GET " + path + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nCookie: " + browser.cookieHeader()
                + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.flush();
        return socket;
    }

    private static int status(HttpTestClient browser, String path) throws Exception {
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

    /** The archives in the temporary folder, the tests' own (see {@code TestTemporaryFolder}). */
    private static List<Path> archives() throws IOException {
        try (Stream<Path> files = Files.list(Path.of(System.getProperty("java.io.tmpdir")))) {
            return files.filter(p -> p.getFileName().toString().startsWith("rrpg-download-")).sorted().toList();
        }
    }

    /** The archives on the server's disk that were not there {@code before}. */
    private static List<Path> archivesSince(List<Path> before) throws IOException {
        return archives().stream().filter(p -> !before.contains(p)).toList();
    }
}
