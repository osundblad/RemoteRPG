package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Downloading and deleting a campaign from its row on the home page, over HTTP as a browser does: the page is in no
 * campaign, so the row names the caller's place, whichever campaign the browser entered last.
 */
@ApplicationTest
class OwnCampaignHttpTests {

    @LocalServerPort
    int port;

    HttpTestClient gm;
    HttpTestClient player;
    JsonNode first;
    JsonNode latest;
    JsonNode joined;

    @BeforeEach
    void setUp() throws Exception {
        gm = new HttpTestClient(port);
        first = create(gm, "Kryptan");
        latest = create(gm, "Entered last");
        player = new HttpTestClient(port);
        joined = HttpTestClient.json(player.post("/api/sessions/join", "{\"joinCode\":\""
                + first.get("joinCode").asString() + "\",\"displayName\":\"Pat\"}"));
    }

    private static JsonNode create(HttpTestClient on, String name) throws Exception {
        return HttpTestClient.json(on.post("/api/sessions",
                "{\"sessionName\":\"" + name + "\",\"displayName\":\"GM\"}"));
    }

    private static String campaignOf(JsonNode place) {
        return "/api/me/logins/" + place.get("participantId").asString() + "/campaign";
    }

    private static String namesOf(HttpTestClient on) throws Exception {
        return String.join(", ", StreamSupport.stream(
                HttpTestClient.json(on.get("/api/me/logins")).spliterator(), false)
                .map(row -> row.get("sessionName").asString()).toList());
    }

    @Test
    void aGmDeletesACampaignThatIsNotTheOneTheyEnteredLast() throws Exception {
        JsonNode preview = HttpTestClient.json(gm.get(campaignOf(first) + "/deletion"));
        assertThat(preview.get("name").asString()).isEqualTo("Kryptan");
        assertThat(preview.get("others")).singleElement()
                .satisfies(other -> assertThat(other.get("name").asString()).isEqualTo("Pat"));

        assertThat(gm.send("DELETE", campaignOf(first), null).statusCode()).isEqualTo(200);

        assertThat(namesOf(gm)).isEqualTo("Entered last");
        assertThat(namesOf(player)).isEmpty();
        assertThat(gm.send("DELETE", campaignOf(first), null).statusCode()).as("deleted already").isEqualTo(404);
    }

    @Test
    void aPlayerMayNot_andSomebodyElseIsNotToldOfIt() throws Exception {
        HttpTestClient stranger = new HttpTestClient(port);
        create(stranger, "Somebody else's");

        for (String path : new String[]{"/deletion", "/export"}) {
            assertThat(player.get(campaignOf(joined) + path).statusCode()).isEqualTo(403);
            assertThat(stranger.get(campaignOf(first) + path).statusCode()).isEqualTo(404);
            assertThat(new HttpTestClient(port).get(campaignOf(first) + path).statusCode()).isEqualTo(401);
        }
        assertThat(player.send("DELETE", campaignOf(joined), null).statusCode()).isEqualTo(403);
        assertThat(player.send("DELETE", campaignOf(first), null).statusCode()).isEqualTo(404);
        assertThat(stranger.send("DELETE", campaignOf(first), null).statusCode()).isEqualTo(404);
        assertThat(namesOf(gm)).isEqualTo("Entered last, Kryptan");
    }

    @Test
    void aGmDownloadsItFromThere() throws Exception {
        HttpResponse<byte[]> archive = gm.send(gm.request(campaignOf(first) + "/export").build(),
                HttpResponse.BodyHandlers.ofByteArray());

        assertThat(archive.statusCode()).isEqualTo(200);
        assertThat(archive.headers().firstValue("Content-Disposition").orElseThrow()).contains("Kryptan");
        assertThat(archive.body()).startsWith('P', 'K');
    }

    /** The app tells a deleted campaign from being removed by the reason its connection is closed with. */
    @Test
    void whoIsOnTheBoardIsToldThatTheCampaignWasDeleted() throws Exception {
        CompletableFuture<String> closed = new CompletableFuture<>();
        try (HttpClient http = HttpClient.newHttpClient()) {
            WebSocket board = http.newWebSocketBuilder().header("Cookie", player.cookieHeader())
                    .buildAsync(URI.create("ws://localhost:" + port + "/ws?participant="
                            + joined.get("participantId").asString()), new WebSocket.Listener() {
                        @Override
                        public CompletionStage<?> onClose(WebSocket socket, int code, String reason) {
                            closed.complete(code + " " + reason);
                            return null;
                        }
                    }).get(10, TimeUnit.SECONDS);
            try {
                assertThat(gm.send("DELETE", campaignOf(first), null).statusCode()).isEqualTo(200);

                assertThat(closed.get(10, TimeUnit.SECONDS)).isEqualTo("1008 The campaign was deleted");
            } finally {
                board.abort();
            }
        }
    }
}
