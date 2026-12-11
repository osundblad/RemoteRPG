package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpStatusCode;
import se.eris.rrpg.remoterpg.FakeDiscord;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;
import tools.jackson.databind.JsonNode;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Talking to Discord's API about a webhook: a stand-in for it on this computer ({@link FakeDiscord}). */
class DiscordClientTests {

    private FakeDiscord discord;
    private DiscordClient client;
    private String id;
    private DiscordWebhook webhook;

    @BeforeEach
    void startDiscord() throws IOException {
        discord = new FakeDiscord();
        client = new DiscordClient(discord.url());
        id = FakeDiscord.newWebhookId();
        webhook = DiscordWebhook.parse(FakeDiscord.link(id)).orElseThrow();
    }

    @AfterEach
    void stopDiscord() {
        discord.stop();
    }

    @Test
    void aWebhookDiscordKnowsIsTakenWithItsName_andNothingIsPosted() {
        assertThat(client.lookUp(webhook)).isEqualTo(new DiscordClient.Taken(FakeDiscord.NAME));

        assertThat(discord.requestsTo(id)).singleElement()
                .satisfies(request -> assertThat(request.method()).isEqualTo("GET"));
    }

    @Test
    void aWebhookWithoutANameIsCalledWebhook() {
        discord.answerNext(id, 200, "{\"id\":\"" + id + "\"}");

        assertThat(client.lookUp(webhook)).isEqualTo(new DiscordClient.Taken("Webhook"));
    }

    @Test
    void aWebhookDiscordDoesNotKnowIsGone() {
        discord.answerNext(id, 404, "{\"message\":\"Unknown Webhook\",\"code\":10015}");
        discord.answerNext(id, 401, "{\"message\":\"Invalid Webhook Token\",\"code\":50027}");

        assertThat(client.lookUp(webhook)).isEqualTo(new DiscordClient.Gone());
        assertThat(client.lookUp(webhook)).isEqualTo(new DiscordClient.Gone());
    }

    @Test
    void aMessageIsPostedUnderTheNameWithOnlyItsOwnMentions_andWithoutLinkPreviews() {
        DiscordClient.Answer answer = client.post(webhook, new DiscordClient.Message("Hello @everyone <@111>",
                "The Keep", "https://rpg.example.com/logo-512.png", List.of("111")));

        assertThat(answer).isEqualTo(new DiscordClient.Taken(null));
        assertThat(discord.requestsTo(id)).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("POST");
            assertThat(request.query()).isNull();
            JsonNode body = request.body();
            assertThat(body.get("content").asString()).isEqualTo("Hello @everyone <@111>");
            assertThat(body.get("username").asString()).isEqualTo("The Keep");
            assertThat(body.get("avatar_url").asString()).isEqualTo("https://rpg.example.com/logo-512.png");
            assertThat(body.get("allowed_mentions").get("parse").isEmpty()).isTrue();
            assertThat(body.get("allowed_mentions").get("users").get(0).asString()).isEqualTo("111");
            assertThat(body.get("flags").asInt()).isEqualTo(4);
        });
    }

    @Test
    void aMessageWithoutANameIsPostedUnderTheWebhooksOwn_inItsThread() {
        DiscordWebhook inThread = DiscordWebhook.parse(FakeDiscord.link(id) + "?thread_id=42").orElseThrow();

        client.post(inThread, new DiscordClient.Message("Hello", null, null, null));

        assertThat(discord.requestsTo(id)).singleElement().satisfies(request -> {
            assertThat(request.query()).isEqualTo("thread_id=42");
            assertThat(request.body().has("username")).isFalse();
            assertThat(request.body().has("avatar_url")).isFalse();
        });
    }

    @Test
    void aMessageTooLongForDiscordIsCut() {
        DiscordClient.Message message = new DiscordClient.Message("x".repeat(2500), null, null, null);

        assertThat(message.content()).hasSize(DiscordClient.MAX_CONTENT).endsWith("…");
    }

    @Test
    void tooManyMessagesWaitAsLongAsDiscordSays() {
        discord.answerNext(id, 429, "{\"message\":\"You are being rate limited.\",\"retry_after\":0.25,"
                + "\"global\":false}");

        assertThat(client.post(webhook, new DiscordClient.Message("Hi", null, null, null)))
                .isEqualTo(new DiscordClient.Wait(Duration.ofMillis(250)));
    }

    @Test
    void anUnreachableDiscordDidNotAnswer() throws IOException {
        int closed;
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            closed = socket.getLocalPort();
        }
        DiscordClient gone = new DiscordClient("http://localhost:" + closed);

        assertThat(gone.lookUp(webhook)).isEqualTo(new DiscordClient.NoAnswer());
        assertThat(gone.post(webhook, new DiscordClient.Message("Hi", null, null, null)))
                .isEqualTo(new DiscordClient.NoAnswer());
    }

    @ParameterizedTest
    @CsvSource(nullValues = "-", delimiterString = " | ", value = {
            "500 | -      | -    | NoAnswer",
            "503 | -      | -    | NoAnswer",
            "401 | -      | -    | Gone",
            "404 | -      | -    | Gone",
            "404 | 10015  | -    | Gone",
            "400 | 50027  | -    | Gone",
            "400 | 220001 | -    | The channel is a forum, where Discord wants a thread: make the webhook in a text channel.",
            "404 | 10003  | -    | Discord doesn't know the thread the link names.",
            "403 | -      | -    | Discord says the webhook may not post in its channel.",
            "400 | 50013  | -    | Discord says the webhook may not post in its channel.",
            "400 | 50035  | -    | Discord refused the message (400, code 50035).",
            "413 | -      | -    | Discord refused the message (413).",
            "429 | -      | 2.5  | Wait PT2.5S",
            "429 | -      | -    | Wait PT1S",
            "429 | -      | 9999 | Wait PT1H",
    })
    void whatEachErrorMeans(int status, Integer code, Double retryAfter, String meaning) {
        DiscordClient.Answer answer = DiscordClient.refusal(HttpStatusCode.valueOf(status),
                new DiscordClient.Error(code, retryAfter));

        assertThat(switch (answer) {
            case DiscordClient.NoAnswer _ -> "NoAnswer";
            case DiscordClient.Gone _ -> "Gone";
            case DiscordClient.Refused refused -> refused.why();
            case DiscordClient.Wait wait -> "Wait " + wait.after();
            case DiscordClient.Taken _ -> "Taken";
        }).isEqualTo(meaning);
    }
}
