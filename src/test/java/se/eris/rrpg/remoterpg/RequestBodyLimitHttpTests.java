package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

import java.io.ByteArrayInputStream;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/** A request body other than a file upload has a size limit, here 1 KB, whether or not it says how large it is. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "rrpg.max-body=1KB")
class RequestBodyLimitHttpTests {

    @LocalServerPort
    int port;

    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    private String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/status")).build(),
                HttpResponse.BodyHandlers.discarding());
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }

    private int create(HttpRequest.BodyPublisher body) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/sessions"))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(body).build(),
                HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    /** A campaign's JSON, padded with spaces (which JSON allows) to the length asked for. */
    private static String campaign(int length) {
        String json = "{\"sessionName\":\"Limits\",\"displayName\":\"GM\"}";
        return json + " ".repeat(Math.max(0, length - json.length()));
    }

    @Test
    void aBodyWithinTheLimitIsRead() throws Exception {
        assertThat(create(HttpRequest.BodyPublishers.ofString(campaign(1000)))).isEqualTo(200);
    }

    @Test
    void aBodyThatSaysItIsLargerIsRefusedAtOnce() throws Exception {
        assertThat(create(HttpRequest.BodyPublishers.ofString(campaign(2000)))).isEqualTo(413);
    }

    /** Sent in chunks, without saying how large it is: it is read up to the limit and refused. */
    @Test
    void aBodyThatDoesNotSayHowLargeItIsStopsBeingReadAtTheLimit() throws Exception {
        byte[] body = campaign(2000).getBytes(StandardCharsets.UTF_8);

        int status = create(HttpRequest.BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(body)));

        assertThat(status).isIn(400, 413);
    }
}
