package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.JsonNode;

import java.io.IOException;
import java.util.List;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Which of the app's files production's Caddy lets browsers keep for good: those Angular names with a hash of what
 * they hold, and no others; and what it takes out of requests and answers. The Caddyfile is read by the Caddy image docker-compose.yaml pins, as production reads it
 * (see {@link LogRetentionTests}).
 */
@Tag(TestTags.DOCKER)
class HashedFilesTests {

    private static JsonNode route;

    @BeforeAll
    static void theRouteOfTheHashedFiles() throws IOException {
        JsonNode site = LogRetentionTests.adaptedCaddyfile().path("apps").path("http").path("servers").path("srv0")
                .path("routes").get(0).path("handle").get(0).path("routes");
        for (JsonNode candidate : site) {
            if (candidate.path("match").path(0).has("path_regexp")) {
                route = candidate;
            }
        }
        assertThat(route).as("the route matched by a pattern of paths").isNotNull();
    }

    private static Pattern hashed() {
        return Pattern.compile(route.path("match").get(0).path("path_regexp").path("pattern").asString());
    }

    @Test
    void aHashedFileIsKeptForAYear_andNeverAskedForAgain() {
        JsonNode response = route.path("handle").get(0).path("response");

        assertThat(route.path("handle").get(0).path("handler").asString()).isEqualTo("headers");
        assertThat(response.path("set").path("Cache-Control").get(0).asString())
                .isEqualTo("public, max-age=31536000, immutable");
        // In place of what the app says, once the app has answered
        assertThat(response.path("deferred").asBoolean()).isTrue();
        assertThat(response.path("delete")).extracting(JsonNode::asString)
                .contains("Pragma", "Expires");
    }

    /** Caches may share these files, so none of a visitor's cookies goes with one. */
    @Test
    void aHashedFileComesWithoutCookies() {
        assertThat(route.path("handle").get(0).path("response").path("delete")).extracting(JsonNode::asString)
                .contains("Set-Cookie");
    }

    /** What a caller says of the address it called, which only Caddy may say, is not passed on to the app. */
    @Test
    void theAppGetsNoForwardedHeadersOfTheCallers() throws IOException {
        List<JsonNode> dropped = LogRetentionTests.adaptedCaddyfile().findValues("headers").stream()
                .map(headers -> headers.path("request").path("delete")).filter(JsonNode::isArray).toList();

        assertThat(dropped).singleElement().satisfies(names -> assertThat(names).extracting(JsonNode::asString)
                .containsExactlyInAnyOrder("Forwarded", "X-Forwarded-Port"));
    }

    /** The names of a build: the app, its styles, its lazy parts and the background designer's worker. */
    @ParameterizedTest
    @ValueSource(strings = {"/main-EE3O57ZJ.js", "/styles-IUJ6EPQX.css", "/chunk-B_PYbOU2.js", "/chunk-C-6kvLEg.js",
            "/polyfills-5CFQRCPP.js", "/worker-U53GT7PW.js"})
    void aFileNamedWithItsHashIsOne(String path) {
        assertThat(hashed().matcher(path).find()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"/", "/index.html", "/main.js", "/worker.js", "/telegram-login.js", "/join-hero.jpg",
            "/help/chunk-B_PYbOU2.js", "/api/chunk-B_PYbOU2.js", "/api/sessions", "/chunk-B_PYbOU2.js/more",
            "/chunk-B_PYbOU2.json", "/chunk-short.js", "/worker-U53GT7PW.js.map", "/other-U53GT7PW.js"})
    void noOtherFileIs_norAnAnswerOfTheApi(String path) {
        assertThat(hashed().matcher(path).find()).isFalse();
    }
}
