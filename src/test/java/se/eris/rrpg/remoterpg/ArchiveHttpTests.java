package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayOutputStream;
import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/** Export downloads a ZIP file and import takes it back as a multipart upload. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ArchiveHttpTests {

    private static final String BOUNDARY = "archive-boundary";

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    private String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(), HttpResponse.BodyHandlers.discarding());
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }

    @Test
    void aGameMasterCanDownloadACampaignAndUploadItAgain() throws Exception {
        HttpResponse<String> created = http.send(HttpRequest.newBuilder(uri("/api/sessions"))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(
                                "{\"sessionName\":\"Lost Mine\",\"displayName\":\"Morgan\"}"))
                        .build(),
                HttpResponse.BodyHandlers.ofString());
        String sessionId = json.readTree(created.body()).get("sessionId").asString();

        HttpResponse<byte[]> exported = http.send(
                HttpRequest.newBuilder(uri("/api/admin/sessions/" + sessionId + "/export")).build(),
                HttpResponse.BodyHandlers.ofByteArray());

        assertThat(exported.statusCode()).isEqualTo(200);
        assertThat(exported.headers().firstValue("Content-Type")).hasValue("application/zip");
        assertThat(exported.headers().firstValue("Content-Disposition")).get().asString()
                .startsWith("attachment").contains("Lost Mine.rrpg.zip");

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + BOUNDARY + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"c.rrpg.zip\"\r\n"
                + "Content-Type: application/zip\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(exported.body());
        body.write(("\r\n--" + BOUNDARY + "--\r\n").getBytes(StandardCharsets.UTF_8));
        HttpResponse<String> imported = http.send(HttpRequest.newBuilder(uri("/api/admin/sessions/import"))
                        .header("Content-Type", "multipart/form-data; boundary=" + BOUNDARY)
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
                        .build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(imported.statusCode()).isEqualTo(200);
        JsonNode info = json.readTree(imported.body());
        assertThat(info.get("sessionId").asString()).isNotEqualTo(sessionId);
        assertThat(info.get("sessionName").asString()).isEqualTo("Lost Mine");
        assertThat(info.get("role").asString()).isEqualTo("GM");
    }

    @Test
    void exportingNeedsALogin() throws Exception {
        HttpResponse<Void> response = http.send(
                HttpRequest.newBuilder(uri("/api/admin/sessions/00000000-0000-0000-0000-000000000000/export")).build(),
                HttpResponse.BodyHandlers.discarding());
        assertThat(response.statusCode()).isEqualTo(401);
    }
}
