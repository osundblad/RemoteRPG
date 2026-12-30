package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.TestPropertySource;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.HttpTestClient;
import se.eris.rrpg.remoterpg.TestTags;
import tools.jackson.databind.json.JsonMapper;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.Socket;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** Bodies whose rest does not come take no more than their share, and are read only from who may send them. */
@Tag(TestTags.SLOW)
@ApplicationTest
@TestPropertySource(properties = {"rrpg.max-body=1MB", "rrpg.bodies.at-once=16MB", "rrpg.bodies.start=1s"})
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class ArrivingBodiesHttpTests {

    private static final int BODY = 1024 * 1024;

    @LocalServerPort
    int port;
    @Autowired
    ArrivingBodies bodies;

    private final JsonMapper json = JsonMapper.builder().build();
    private final List<Socket> open = new ArrayList<>();
    private HttpTestClient gm;
    private String project;
    private String invite;

    @BeforeEach
    void aProject() throws Exception {
        gm = new HttpTestClient(port);
        invite = json.readTree(gm.post("/api/sessions", "{\"sessionName\":\"Bodies\",\"displayName\":\"GM\"}").body())
                .toString();
        project = "/api/generator/projects/" + json.readTree(gm.post("/api/generator/projects",
                "{\"name\":\"Bodies " + UUID.randomUUID() + "\",\"description\":\"\",\"isPublic\":false}").body())
                .get("id").asString();
        gm.post(project + "/tables", "{\"name\":\"loot\"}");
    }

    @AfterEach
    void close() throws IOException {
        for (Socket socket : open) {
            socket.close();
        }
        await().untilAsserted(() -> assertThat(bodies.underWay()).isZero());
    }

    /** Sends all of a large table but its last byte. */
    private Socket stalled(HttpTestClient browser) throws Exception {
        Socket socket = new Socket("localhost", port);
        open.add(socket);
        socket.setSoTimeout(30_000);
        socket.getOutputStream().write(("PUT " + project + "/tables/loot HTTP/1.1\r\nHost: localhost:" + port
                + "\r\nCookie: " + browser.cookieHeader() + "\r\nX-XSRF-TOKEN: " + browser.xsrf()
                + "\r\nContent-Type: application/json\r\nContent-Length: " + BODY + "\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        return socket;
    }

    private static String status(Socket socket) throws IOException {
        return new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.US_ASCII)).readLine();
    }

    @Test
    void stalledBodiesTakeNoMoreThanTheirCallersShare() throws Exception {
        byte[] most = " ".repeat(BODY - 1).getBytes(StandardCharsets.US_ASCII);
        for (int i = 1; i <= 4; i++) {
            stalled(gm).getOutputStream().write(most);
            long arrived = i * (long) (BODY - 1 - ArrivingBodies.FREE);
            await().untilAsserted(() -> assertThat(bodies.underWay()).isEqualTo(arrived));
        }

        HttpResponse<String> refused = gm.send("PUT", project + "/tables/loot", " ".repeat(BODY / 2));

        assertThat(refused.statusCode()).isEqualTo(503);
        assertThat(refused.headers().firstValue("Retry-After")).contains("5");
        assertThat(refused.body()).contains("The server is busy; try again in a moment");
        assertThat(gm.post(project + "/forms", "{\"name\":\"a.yaml\",\"content\":\"" + "x".repeat(BODY / 2) + "\"}")
                .statusCode()).as("one read as JSON").isEqualTo(503);
        assertThat(gm.send("PUT", project + "/tables/loot", "{\"entries\":[{\"result\":\"a\"}]}").statusCode())
                .as("a small one").isEqualTo(200);
    }

    @Test
    void aBodyThatComesTooSlowlyIsRefused() throws Exception {
        Socket slow = stalled(gm);
        slow.getOutputStream().write(' ');
        Thread.sleep(2200);
        slow.getOutputStream().write(' ');

        assertThat(status(slow)).startsWith("HTTP/1.1 408");
    }

    @Test
    void aPlayerIsRefusedBeforeTheirBodyIsRead() throws Exception {
        HttpTestClient player = new HttpTestClient(port);
        HttpResponse<String> joined = player.post("/api/sessions/join", "{\"joinCode\":\""
                + json.readTree(invite).get("joinCode").asString() + "\",\"displayName\":\"Pim\"}");
        assertThat(joined.statusCode()).isEqualTo(200);

        Socket sent = stalled(player); // the head alone

        assertThat(status(sent)).startsWith("HTTP/1.1 403");
    }
}
