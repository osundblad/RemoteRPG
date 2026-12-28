package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.HttpTestClient;
import tools.jackson.databind.json.JsonMapper;

import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** What a table project's large answers take is counted for as long as their clients read them, and no longer. */
@ApplicationTest
@Timeout(value = 60, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class LargeAnswersHttpTests {

    /** Labels of some 6 bytes each: more than the connection's buffers take. */
    private static final int LABELS = 600_000;

    @LocalServerPort
    int port;
    @Autowired
    LargeAnswers answers;

    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void anAnswerIsCountedUntilItsClientHasGone() throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        browser.post("/api/sessions", "{\"sessionName\":\"Large\",\"displayName\":\"GM\"}");
        String project = "/api/generator/projects/" + json.readTree(browser.post("/api/generator/projects",
                "{\"name\":\"Large " + UUID.randomUUID() + "\",\"description\":\"\",\"isPublic\":false}").body())
                .get("id").asString();
        browser.post(project + "/tables", "{\"name\":\"loot\"}");
        String labels = IntStream.range(0, LABELS).mapToObj(i -> "\"" + (1_000_000 + i) + "\"")
                .collect(Collectors.joining(","));
        HttpResponse<String> saved = browser.send("PUT", project + "/tables/loot",
                "{\"entries\":[{\"result\":\"a\"}],\"labels\":[" + labels + "]}");
        assertThat(saved.statusCode()).isEqualTo(200);
        assertThat(saved.headers().firstValue("Content-Type")).contains("application/json");
        await().untilAsserted(() -> assertThat(answers.underWay()).as("read whole").isZero());

        for (String path : new String[]{"/tables/loot", "/texts"}) {
            try (Socket slow = new Socket()) {
                slow.setReceiveBufferSize(4096);
                slow.connect(new InetSocketAddress("localhost", port));
                slow.getOutputStream().write(("GET " + project + path + " HTTP/1.1\r\nHost: localhost:" + port
                        + "\r\nCookie: " + browser.cookieHeader() + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                await().untilAsserted(() -> assertThat(answers.underWay()).as(path).isGreaterThan(LargeAnswers.SMALL));
                Thread.sleep(300);
                assertThat(answers.underWay()).as("still being sent").isGreaterThan(LargeAnswers.SMALL);
            }
            await().untilAsserted(() -> assertThat(answers.underWay()).as("gone").isZero());
        }
    }
}
