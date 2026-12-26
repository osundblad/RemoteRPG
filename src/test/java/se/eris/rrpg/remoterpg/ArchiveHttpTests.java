package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.web.RequestsUnderWay;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayOutputStream;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/** Export downloads a ZIP file and import takes it back as a multipart upload. */
@ApplicationTest
class ArchiveHttpTests {

    private static final String BOUNDARY = "archive-boundary";

    @LocalServerPort
    int port;
    @Autowired
    RequestsUnderWay underWay;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    @Test
    void aGameMasterCanDownloadACampaignAndUploadItAgain() throws Exception {
        HttpResponse<String> created = browser.post("/api/sessions",
                "{\"sessionName\":\"Lost Mine\",\"displayName\":\"Morgan\"}");
        String sessionId = json.readTree(created.body()).get("sessionId").asString();

        String export = "/api/admin/sessions/" + sessionId + "/export";
        HttpResponse<byte[]> exported = browser.send(browser.request(export).build(),
                HttpResponse.BodyHandlers.ofByteArray());
        underWay.awaitEnded(export);

        assertThat(exported.statusCode()).isEqualTo(200);
        assertThat(exported.headers().firstValue("Content-Type")).hasValue("application/zip");
        assertThat(exported.headers().firstValue("Content-Disposition")).get().asString()
                .startsWith("attachment").contains("Lost Mine.rrpg.zip");

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + BOUNDARY + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"c.rrpg.zip\"\r\n"
                + "Content-Type: application/zip\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(exported.body());
        body.write(("\r\n--" + BOUNDARY + "--\r\n").getBytes(StandardCharsets.UTF_8));
        HttpResponse<String> imported = browser.send(browser.request("/api/admin/sessions/import")
                        .header("Content-Type", "multipart/form-data; boundary=" + BOUNDARY)
                        .header("X-XSRF-TOKEN", browser.xsrf())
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
        HttpResponse<Void> response = browser.send(
                browser.request("/api/admin/sessions/00000000-0000-0000-0000-000000000000/export").build(),
                HttpResponse.BodyHandlers.discarding());
        assertThat(response.statusCode()).isEqualTo(401);
    }

    @Test
    void aMapFileUploadedOutsideAnyCampaignBecomesANewCampaign() throws Exception {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + BOUNDARY + "\r\n"
                + "Content-Disposition: form-data; name=\"file\"; filename=\"Cellar.dd2vtt\"\r\n"
                + "Content-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        body.write(VttCampaignTests.cellar());
        body.write(("\r\n--" + BOUNDARY + "--\r\n").getBytes(StandardCharsets.UTF_8));
        HttpResponse<String> imported = browser.send(browser.request("/api/admin/sessions/import")
                        .header("Content-Type", "multipart/form-data; boundary=" + BOUNDARY)
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
                        .build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(imported.statusCode()).isEqualTo(200);
        JsonNode info = json.readTree(imported.body());
        assertThat(info.get("sessionName").asString()).isEqualTo("Cellar");
        assertThat(info.get("role").asString()).isEqualTo("GM");
        assertThat(info.get("displayName").asString()).isEqualTo("Game Master");
    }
}
