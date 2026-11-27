package se.eris.rrpg.remoterpg;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.stream.Collectors;

/**
 * A browser for the tests of a server on a random port: it keeps its cookies (the HTTP session, the campaign logins)
 * and sends the CSRF token back in the X-XSRF-TOKEN header, as the Angular app does. Each one is a browser of its
 * own, with cookies of its own.
 */
public class HttpTestClient {

    private static final ObjectMapper JSON = new ObjectMapper();

    private final int port;
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();
    /** The campaign login a tab of the app uses (its X-Participant-Id header), or null for the browser's latest. */
    private String participant;

    public HttpTestClient(int port) {
        this.port = port;
    }

    /** The address of the path on the server. */
    public URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    /** A request for the path, naming the tab's campaign login when one is set. */
    public HttpRequest.Builder request(String path) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(uri(path));
        return participant == null ? builder : builder.header("X-Participant-Id", participant);
    }

    /** Sends the request with this browser's cookies. */
    public <T> HttpResponse<T> send(HttpRequest request, HttpResponse.BodyHandler<T> body) throws Exception {
        return http.send(request, body);
    }

    /** The CSRF token, from its cookie, which any request to the server hands out. */
    public String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(), HttpResponse.BodyHandlers.discarding());
        return cookie("XSRF-TOKEN");
    }

    /** The value of this browser's cookie of the name. */
    public String cookie(String name) {
        return cookies.getCookieStore().getCookies().stream().filter(c -> c.getName().equals(name)).findFirst()
                .orElseThrow().getValue();
    }

    /** Forgets this browser's cookie of the name, as a browser whose cookies are cleared does. */
    public void forget(String name) {
        cookies.getCookieStore().getCookies().stream().filter(c -> c.getName().equals(name)).toList()
                .forEach(c -> cookies.getCookieStore().remove(null, c));
    }

    /** This browser's cookies as a Cookie header, for a connection made otherwise (a WebSocket). */
    public String cookieHeader() {
        return cookies.getCookieStore().getCookies().stream().map(c -> c.getName() + "=" + c.getValue())
                .collect(Collectors.joining("; "));
    }

    /** Gets the path, as the tab's campaign login when one is set. */
    public HttpResponse<String> get(String path) throws Exception {
        return http.send(request(path).build(), HttpResponse.BodyHandlers.ofString());
    }

    /** Posts the JSON body, with the CSRF token. */
    public HttpResponse<String> post(String path, String json) throws Exception {
        return send("POST", path, json);
    }

    /** Sends a request of the method with the JSON body (none when null), with the CSRF token. */
    public HttpResponse<String> send(String method, String path, String json) throws Exception {
        HttpRequest.Builder request = request(path).header("X-XSRF-TOKEN", xsrf()).method(method, json == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(json));
        if (json != null) {
            request.header("Content-Type", "application/json");
        }
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    /** The response's body as JSON. */
    public static JsonNode json(HttpResponse<String> response) {
        return JSON.readTree(response.body());
    }

    /** The tab's campaign login, by participant id; null for the browser's latest. */
    public String participant() {
        return participant;
    }

    public void participant(String participant) {
        this.participant = participant;
    }
}
