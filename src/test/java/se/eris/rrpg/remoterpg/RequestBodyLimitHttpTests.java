package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.tomcat.TomcatWebServer;
import org.springframework.boot.web.server.context.WebServerApplicationContext;
import org.springframework.context.annotation.Import;
import org.springframework.web.filter.FormContentFilter;

import java.io.ByteArrayInputStream;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A request body other than a file upload has a size limit, here 1 KB, whether or not it says how large it is; also a
 * change to a campaign, whose body is read whole before the change takes the campaign's turn.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = "rrpg.max-body=1KB")
class RequestBodyLimitHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    WebServerApplicationContext context;

    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    private int create(HttpRequest.BodyPublisher body) throws Exception {
        return browser.send(browser.request("/api/sessions")
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .POST(body).build(),
                HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    /** A campaign's JSON, padded with spaces (which JSON allows) to the length asked for. */
    private static String campaign(int length) {
        String json = "{\"sessionName\":\"Limits\",\"displayName\":\"GM\"}";
        return json + " ".repeat(Math.max(0, length - json.length()));
    }

    /**
     * A path that escapes a letter, which Spring reads unescaped: refused before anything else, so that it can neither
     * pass for a route open to anybody nor for no route of the API at all (whose requests each caller has only so many
     * of at once, see RequestsInFlight), whatever it is sent with.
     */
    @Test
    void aPathWithALetterEscapedIsRefused() throws Exception {
        for (String path : List.of("/api/session%73/join", "/%61pi/sessions", "/%61pi/auth/status")) {
            HttpResponse<String> refused = browser.send(browser.request(path)
                            .header("Content-Type", "application/json")
                            .header("X-XSRF-TOKEN", browser.xsrf())
                            .POST(HttpRequest.BodyPublishers.ofString(campaign(500))).build(),
                    HttpResponse.BodyHandlers.ofString());

            assertThat(refused.statusCode()).as(path).isEqualTo(400);
            assertThat(refused.body()).as(path).contains("is not to be escaped");
        }
        HttpResponse<String> status = browser.send(browser.request("/%61pi/auth/status").build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(status.statusCode()).isEqualTo(400);
        assertThat(browser.send(browser.request("/api/auth/status").build(), HttpResponse.BodyHandlers.discarding())
                .statusCode()).isEqualTo(200);
    }

    @Test
    void aBodyWithinTheLimitIsRead() throws Exception {
        assertThat(create(HttpRequest.BodyPublishers.ofString(campaign(1000)))).isEqualTo(200);
    }

    @Test
    void aBodyThatSaysItIsLargerIsRefusedAtOnce() throws Exception {
        assertThat(create(HttpRequest.BodyPublishers.ofString(campaign(2000)))).isEqualTo(413);
    }

    /**
     * Sent in chunks, without saying how large it is, on a route with no campaign in its path: it is read up to the
     * limit, as the handler reads it, and refused as too large.
     */
    @Test
    void aBodyThatDoesNotSayHowLargeItIsStopsBeingReadAtTheLimit() throws Exception {
        byte[] body = campaign(2000).getBytes(StandardCharsets.UTF_8);

        int status = create(HttpRequest.BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(body)));

        assertThat(status).isEqualTo(413);
    }

    /** As a table saved in chunks past the limit: 413, though the project's route has no campaign in its path. */
    @Test
    void aTableSavedInChunksPastTheLimitIsTooLarge() throws Exception {
        newCampaign(); // a game master's login, as saving a table wants one
        String json = "{\"name\":\"big\"}";
        byte[] body = (json + " ".repeat(2000)).getBytes(StandardCharsets.UTF_8);

        HttpResponse<String> saved = browser.send(browser.request(
                                "/api/generator/projects/" + UUID.randomUUID() + "/tables/big")
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .PUT(HttpRequest.BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(body))).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(saved.statusCode()).as(saved.body()).isEqualTo(413);
        assertThat(saved.body()).contains("larger than 1024 bytes");
    }

    /** Creates a campaign, signed in as its GM, and returns its id. */
    private String newCampaign() throws Exception {
        HttpResponse<String> created = browser.post("/api/sessions", campaign(0));
        Matcher id = Pattern.compile("\"sessionId\":\"([^\"]+)\"").matcher(created.body());
        assertThat(id.find()).as(created.body()).isTrue();
        return id.group(1);
    }

    /** Renames the campaign with a name padded to the body's length, sent in chunks without saying how large it is. */
    private HttpResponse<String> renameInChunks(String campaignId, int length) throws Exception {
        String json = "{\"name\":\"Renamed\"}";
        byte[] body = (json + " ".repeat(Math.max(0, length - json.length()))).getBytes(StandardCharsets.UTF_8);
        return browser.send(browser.request("/api/sessions/" + campaignId + "/name")
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .PUT(HttpRequest.BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(body))).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void aChangeToACampaignIsReadWholeAndHandled() throws Exception {
        HttpResponse<String> renamed = renameInChunks(newCampaign(), 1000);

        assertThat(renamed.statusCode()).isEqualTo(200);
        assertThat(renamed.body()).contains("Renamed");
    }

    @Test
    void aChangeToACampaignPastTheLimitIsRefused() throws Exception {
        assertThat(renameInChunks(newCampaign(), 2000).statusCode()).isEqualTo(413);
    }

    /**
     * The servlet container reads at most 64 KB of a form's fields, wherever it is read: the sign-in routes' filters
     * read one before any limit of the app's own.
     */
    @Test
    void theServerReadsNoMoreThan64KBOfAForm() {
        TomcatWebServer server = (TomcatWebServer) context.getWebServer();

        assertThat(server.getTomcat().getConnector().getMaxPostSize()).isEqualTo(64 * 1024);
    }

    /** A form sent with PUT, PATCH or DELETE is not read for its fields: the app sends none. */
    @Test
    void aFormSentWithPutPatchOrDeleteIsNotRead() {
        assertThat(context.getBeansOfType(FormContentFilter.class)).isEmpty();
    }
}
