package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.HttpTestClient;
import se.eris.rrpg.remoterpg.service.LibraryService;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/** An upload to the image library as the page sends it, through the server's limits on the parts of a body. */
@ApplicationTest
class LibraryUploadHttpTests {

    /** More than the parts Tomcat takes of one body (50). */
    private static final int LABELS = 60;

    @LocalServerPort
    int port;
    @Autowired
    LibraryService library;

    private final List<UUID> labels = new ArrayList<>();

    @AfterEach
    void deleteLabels() {
        labels.forEach(library::deleteLabel);
    }

    @Test
    void aPictureMayHaveMoreLabelsThanABodyHasParts_allInOne() throws Exception {
        for (int i = 0; i < LABELS; i++) {
            labels.add(library.createLabel("many " + UUID.randomUUID()).id());
        }
        HttpTestClient gm = new HttpTestClient(port);
        assertThat(gm.post("/api/sessions", "{\"sessionName\":\"Labels\",\"displayName\":\"Morgan\"}").statusCode())
                .isEqualTo(200);

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.writeBytes(("--parts\r\nContent-Disposition: form-data; name=\"label\"\r\n\r\n"
                + labels.stream().map(UUID::toString).collect(Collectors.joining(","))
                + "\r\n--parts\r\nContent-Disposition: form-data; name=\"file\"; filename=\"lion.png\"\r\n"
                + "Content-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        BufferedImage picture = new BufferedImage(1, 1, BufferedImage.TYPE_INT_RGB);
        picture.setRGB(0, 0, 0x123456);
        ImageIO.write(picture, "png", body);
        body.writeBytes("\r\n--parts--\r\n".getBytes(StandardCharsets.UTF_8));
        HttpResponse<String> uploaded = gm.send(gm.request("/api/library/images")
                        .header("Content-Type", "multipart/form-data; boundary=parts")
                        .header("X-XSRF-TOKEN", gm.xsrf())
                        .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray())).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(uploaded.statusCode()).as(uploaded.body()).isEqualTo(200);
        assertThat(HttpTestClient.json(uploaded).get("labelsPut").size()).isEqualTo(LABELS);
    }
}
