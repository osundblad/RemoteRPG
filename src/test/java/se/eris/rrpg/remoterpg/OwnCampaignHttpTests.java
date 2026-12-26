package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.web.RequestsUnderWay;
import tools.jackson.databind.JsonNode;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.net.http.WebSocket;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Renaming, downloading, deleting, restoring, archiving and leaving a campaign from its row on the home page, over HTTP
 * as a browser does: the page is in no campaign, so the row names the caller's place, whichever campaign the browser
 * entered last.
 */
@ApplicationTest
class OwnCampaignHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    RequestsUnderWay underWay;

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

    /** Downloads the archive, until the server is done with it too: only then may the next test download one. */
    private HttpResponse<byte[]> download(HttpTestClient on, String path) throws Exception {
        HttpResponse<byte[]> archive = on.send(on.request(path).build(), HttpResponse.BodyHandlers.ofByteArray());
        underWay.awaitEnded(path);
        return archive;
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
    void aGmRenamesItForEverybody_andAPlayerMayNot() throws Exception {
        String longest = "x".repeat(100);
        assertThat(player.send("PUT", campaignOf(joined) + "/name", "{\"name\":\"Pat's\"}").statusCode())
                .isEqualTo(403);
        assertThat(player.send("PUT", campaignOf(first) + "/name", "{\"name\":\"Pat's\"}").statusCode())
                .as("somebody else's place").isEqualTo(404);
        for (String refused : new String[]{"\" \"", "null", "\"" + longest + "x\""}) {
            assertThat(gm.send("PUT", campaignOf(first) + "/name", "{\"name\":" + refused + "}").statusCode())
                    .as(refused).isEqualTo(400);
        }
        assertThat(namesOf(player)).isEqualTo("Kryptan");

        HttpResponse<String> renamed = gm.send("PUT", campaignOf(first) + "/name", "{\"name\":\" Dark Woods \"}");

        assertThat(renamed.statusCode()).isEqualTo(200);
        assertThat(HttpTestClient.json(renamed).get("name").asString()).isEqualTo("Dark Woods");
        assertThat(namesOf(gm)).isEqualTo("Entered last, Dark Woods");
        assertThat(namesOf(player)).isEqualTo("Dark Woods");
        assertThat(gm.send("PUT", campaignOf(first) + "/name", "{\"name\":\"" + longest + "\"}").statusCode())
                .isEqualTo(200);
    }

    /** Entering as a player narrows only what they do on the board, as it does for deleting and downloading. */
    @Test
    void aGmWhoEnteredAsAPlayerStillRenamesItFromThere() throws Exception {
        assertThat(gm.post("/api/me/logins/" + first.get("participantId").asString() + "?asPlayer=true", "")
                .statusCode()).isEqualTo(200);

        assertThat(gm.send("PUT", campaignOf(first) + "/name", "{\"name\":\"Dark Woods\"}").statusCode())
                .isEqualTo(200);

        assertThat(namesOf(player)).isEqualTo("Dark Woods");
    }

    @Test
    void aGmDownloadsItFromThere() throws Exception {
        HttpResponse<byte[]> archive = download(gm, campaignOf(first) + "/export");

        assertThat(archive.statusCode()).isEqualTo(200);
        assertThat(archive.headers().firstValue("Content-Disposition").orElseThrow()).contains("Kryptan");
        assertThat(archive.body()).startsWith('P', 'K');
    }

    /** The app tells a deleted campaign from being removed by the reason its connection is closed with. */
    @Test
    void whoIsOnTheBoardIsToldThatTheCampaignWasDeleted() throws Exception {
        assertThat(closeReasonOfTheBoard(() -> gm.send("DELETE", campaignOf(first), null)))
                .isEqualTo("1008 The campaign was deleted");
    }

    @Test
    void whoLeavesIsOffTheirBoard_andTheBrowserOutOfTheCampaign() throws Exception {
        assertThat(closeReasonOfTheBoard(() -> player.send("POST", campaignOf(joined) + "/leave", null)))
                .isEqualTo("1008 Left the campaign");

        assertThat(namesOf(player)).isEmpty();
        assertThat(gm.send("POST", campaignOf(first) + "/leave", null).statusCode()).as("the only GM").isEqualTo(400);
        assertThat(player.send("POST", campaignOf(first) + "/leave", null).statusCode()).isIn(401, 404);
    }

    @Test
    void anybodyArchivesACampaignForThemselves() throws Exception {
        assertThat(player.send("PUT", campaignOf(joined) + "/archived?archived=true", null).statusCode())
                .isEqualTo(200);

        assertThat(HttpTestClient.json(player.get("/api/me/logins")).get(0).get("archived").asBoolean()).isTrue();
        assertThat(HttpTestClient.json(gm.get("/api/me/logins")).valueStream()
                .filter(row -> row.get("archived").asBoolean())).isEmpty();
    }

    /** Its only login lets the browser in nowhere, but still finds the campaign in the trash. */
    @Test
    void aGmWhoseOnlyCampaignIsInTheTrashDownloadsItRestoresItAndDeletesItForGood() throws Exception {
        HttpTestClient lone = new HttpTestClient(port);
        JsonNode only = create(lone, "Only one");
        assertThat(lone.send("DELETE", campaignOf(only) + "/for-good", null).statusCode()).as("not in the trash")
                .isEqualTo(404);
        assertThat(lone.send("DELETE", campaignOf(only), null).statusCode()).isEqualTo(200);

        assertThat(namesOf(lone)).isEmpty();
        assertThat(lone.get("/api/me/schedules").statusCode()).isEqualTo(200);
        assertThat(HttpTestClient.json(lone.get("/api/me/trash"))).singleElement()
                .satisfies(row -> assertThat(row.get("name").asString()).isEqualTo("Only one"));
        HttpResponse<byte[]> archive = download(lone, campaignOf(only) + "/trash-export");
        assertThat(archive.statusCode()).isEqualTo(200);
        assertThat(archive.body()).startsWith('P', 'K');

        assertThat(lone.send("POST", campaignOf(only) + "/restore", null).statusCode()).isEqualTo(200);
        assertThat(namesOf(lone)).isEqualTo("Only one");

        lone.send("DELETE", campaignOf(only), null);
        assertThat(lone.send("DELETE", campaignOf(only) + "/for-good", null).statusCode()).isEqualTo(200);
        assertThat(HttpTestClient.json(lone.get("/api/me/trash"))).isEmpty();
    }

    @Test
    void nobodyElseReachesTheTrash() throws Exception {
        gm.send("DELETE", campaignOf(first), null);

        assertThat(HttpTestClient.json(player.get("/api/me/trash"))).isEmpty();
        assertThat(player.send("POST", campaignOf(joined) + "/restore", null).statusCode()).isEqualTo(403);
        assertThat(player.send("DELETE", campaignOf(joined) + "/for-good", null).statusCode()).isEqualTo(403);
        assertThat(player.get(campaignOf(joined) + "/trash-export").statusCode()).isEqualTo(403);
        HttpTestClient stranger = new HttpTestClient(port);
        assertThat(stranger.send("POST", campaignOf(first) + "/restore", null).statusCode()).isEqualTo(404);
        assertThat(stranger.send("DELETE", campaignOf(first) + "/for-good", null).statusCode()).isEqualTo(404);
        assertThat(stranger.get(campaignOf(first) + "/trash-export").statusCode()).isEqualTo(404);
    }

    /** The home page names no campaign in its requests: the one entered last, now in the trash, does not stop them. */
    @Test
    void theOtherCampaignsAreReachedWhenTheOneEnteredLastIsDeleted() throws Exception {
        assertThat(gm.send("DELETE", campaignOf(latest), null).statusCode()).isEqualTo(200);

        assertThat(namesOf(gm)).isEqualTo("Kryptan");
        assertThat(gm.get(campaignOf(first) + "/deletion").statusCode()).isEqualTo(200);
    }

    /**
     * A guest who has a shared computer forget them, after the campaign was deleted: the next person there does not come
     * back as them when it is restored.
     */
    @Test
    void aBrowserForgetsAGuestOfACampaignInTheTrash() throws Exception {
        player.participant(joined.get("participantId").asString());
        gm.send("DELETE", campaignOf(first), null);

        assertThat(player.post("/api/logout", "").statusCode()).isEqualTo(200);

        gm.send("POST", campaignOf(first) + "/restore", null);
        assertThat(namesOf(gm)).contains("Kryptan");
        assertThat(namesOf(player)).isEmpty();
    }

    /** What the player's board is closed with once {@code change} was answered with 200. */
    private String closeReasonOfTheBoard(Callable<HttpResponse<String>> change) throws Exception {
        CompletableFuture<String> closed = new CompletableFuture<>();
        CompletableFuture<String> connected = new CompletableFuture<>();
        try (HttpClient http = HttpClient.newHttpClient()) {
            WebSocket board = http.newWebSocketBuilder().header("Cookie", player.cookieHeader())
                    .buildAsync(URI.create("ws://localhost:" + port + "/ws?participant="
                            + joined.get("participantId").asString()), new WebSocket.Listener() {
                        @Override
                        public CompletionStage<?> onText(WebSocket socket, CharSequence frame, boolean last) {
                            connected.complete(frame.toString());
                            return WebSocket.Listener.super.onText(socket, frame, last);
                        }

                        @Override
                        public CompletionStage<?> onClose(WebSocket socket, int code, String reason) {
                            closed.complete(code + " " + reason);
                            return null;
                        }
                    }).get(10, TimeUnit.SECONDS);
            try {
                // The handshake is answered before the server has let the connection in: a change made in between
                // would have it refused as somebody's who is not in the campaign, whatever the change was
                board.sendText("CONNECT\naccept-version:1.2\nheart-beat:0,0\n\n\0", true);
                assertThat(connected.get(10, TimeUnit.SECONDS)).startsWith("CONNECTED");

                assertThat(change.call().statusCode()).isEqualTo(200);

                return closed.get(10, TimeUnit.SECONDS);
            } finally {
                board.abort();
            }
        }
    }
}
