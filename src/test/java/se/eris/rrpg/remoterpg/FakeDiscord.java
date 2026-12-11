package se.eris.rrpg.remoterpg;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A stand-in for Discord's API on this computer, which the shared context ({@link ApplicationTest}) posts to
 * ({@code rrpg.discord.api-url}). It knows every webhook: a lookup is answered with its name, {@value #NAME}, and a post
 * is taken (204), unless a test has told it to answer a webhook otherwise. It keeps what was sent to each webhook. A
 * test makes webhooks of its own ({@link #newWebhookId()}), so the tests sharing it do not see each other's.
 */
@TestConfiguration(proxyBeanMethods = false)
public class FakeDiscord {

    /** The name every webhook has. */
    public static final String NAME = "Haunted Keep hook";

    private static final Pattern PATH = Pattern.compile("/webhooks/(\\d+)/([^/]+)");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** A request sent to a webhook: its method, its query (null: none), and its body as JSON (null: none). */
    public record Request(String method, String query, JsonNode body) {
    }

    /** An answer to give: its status, and its body as JSON (null: none). */
    public record Answer(int status, String body) {
    }

    private final HttpServer server;
    private final Map<String, List<Request>> requests = new ConcurrentHashMap<>();
    private final Map<String, Deque<Answer>> answers = new ConcurrentHashMap<>();

    public FakeDiscord() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    @Bean
    static DynamicPropertyRegistrar discordApiUrl(FakeDiscord discord) {
        return registry -> registry.add("rrpg.discord.api-url", discord::url);
    }

    /** Stops it, as the context closes (or a test that made one for itself ends). */
    @PreDestroy
    public void stop() {
        server.stop(0);
    }

    /** Its address, as Discord's API's. */
    public String url() {
        return "http://localhost:" + server.getAddress().getPort();
    }

    /** A webhook id nobody has used yet. */
    public static String newWebhookId() {
        return String.valueOf(100_000_000_000_000_000L + Math.floorMod(RANDOM.nextLong(), 800_000_000_000_000_000L));
    }

    /** The link of a webhook, as Discord's Copy Webhook URL gives it. */
    public static String link(String webhookId) {
        return "https://discord.com/api/webhooks/" + webhookId + "/tok3n_" + webhookId + "-abcdefghijklmnopqrstuvwxyz";
    }

    /** What was sent to the webhook, first first. */
    public List<Request> requestsTo(String webhookId) {
        return List.copyOf(requests.getOrDefault(webhookId, List.of()));
    }

    /** The messages posted to the webhook, first first. */
    public List<JsonNode> posted(String webhookId) {
        return requestsTo(webhookId).stream().filter(r -> r.method().equals("POST")).map(Request::body).toList();
    }

    /** Answers the next request to the webhook so, after those told before. */
    public void answerNext(String webhookId, int status, String body) {
        answers.computeIfAbsent(webhookId, _ -> new ArrayDeque<>()).add(new Answer(status, body));
    }

    private void handle(HttpExchange exchange) throws IOException {
        Matcher path = PATH.matcher(exchange.getRequestURI().getPath());
        String id = path.matches() ? path.group(1) : "";
        byte[] sent = exchange.getRequestBody().readAllBytes();
        requests.computeIfAbsent(id, _ -> new CopyOnWriteArrayList<>()).add(new Request(exchange.getRequestMethod(),
                exchange.getRequestURI().getRawQuery(), sent.length == 0 ? null : JSON.readTree(sent)));
        Deque<Answer> told = answers.get(id);
        Answer answer;
        synchronized (this) {
            answer = told == null || told.isEmpty() ? null : told.poll();
        }
        if (answer == null) {
            answer = exchange.getRequestMethod().equals("GET")
                    ? new Answer(200, "{\"type\":1,\"id\":\"" + id + "\",\"name\":\"" + NAME + "\"}")
                    : new Answer(204, null);
        }
        byte[] body = answer.body() == null ? new byte[0] : answer.body().getBytes(StandardCharsets.UTF_8);
        if (body.length > 0) {
            exchange.getResponseHeaders().add("Content-Type", "application/json");
        }
        exchange.sendResponseHeaders(answer.status(), body.length == 0 ? -1 : body.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(body);
        }
    }
}
