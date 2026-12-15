package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import tools.jackson.databind.JsonNode;

import java.net.URLEncoder;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;


/**
 * The development-only sign-in (see {@link DevSignInConfiguration}), with the settings of its {@code dev-sign-in}
 * profile: each made-up user signs in with the role they are meant to have, and signing out makes a guest again.
 */
@Import({TestcontainersConfiguration.class, DevSignInConfiguration.class})
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev-sign-in")
class DevSignInTests {

    private static final Pattern CSRF = Pattern.compile("name=\"_csrf\" value=\"([^\"]+)\"");

    @LocalServerPort
    int port;

    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    @Test
    void eachMadeUpUserSignsInWithTheirRole_andSigningOutMakesAGuest() throws Exception {
        assertThat(page()).contains("Not signed in", "Sigrid", "Ada", "Ulla", "Pelle");

        assertThat(signIn("superadmin").statusCode()).isEqualTo(303);
        JsonNode superadmin = status();
        assertThat(superadmin.get("role").asString()).isEqualTo("SUPERADMIN");
        assertThat(superadmin.get("displayName").asString()).isEqualTo("Sigrid");
        assertThat(page()).contains("Signed in as <strong>superadmin@dev.test</strong>");

        signIn("admin");
        assertThat(status().get("role").asString()).isEqualTo("ADMIN");
        signIn("user");
        assertThat(status().get("role").asString()).isEqualTo("USER");
        signIn("pending");
        assertThat(status().get("role").asString()).isEqualTo("PENDING");
        assertThat(status().get("canHost").asBoolean()).isFalse();

        assertThat(post("/api/auth/dev/sign-out", "").statusCode()).isEqualTo(303);
        assertThat(status().get("role").isNull()).isTrue();
        assertThat(signIn("nobody").statusCode()).isEqualTo(400);
    }

    /**
     * Which build runs (from the build info Maven writes into target/classes, see pom.xml) is told to approved users
     * only: not to a user waiting for approval, whose account anybody can make, nor after signing out.
     */
    @Test
    void onlyApprovedUsersAreToldWhichBuildRuns() throws Exception {
        for (String approved : new String[]{"superadmin", "admin", "user"}) {
            signIn(approved);
            assertThat(Instant.parse(status().path("version").path("builtAt").asString())).as(approved)
                    .isBetween(Instant.parse("2026-12-15T00:00:00Z"), Instant.now());
        }

        signIn("pending");
        JsonNode waiting = status();
        assertThat(waiting.get("role").asString()).isEqualTo("PENDING");
        assertThat(waiting.get("version").isNull()).isTrue();
        post("/api/auth/dev/sign-out", "");
        JsonNode signedOut = status();
        assertThat(signedOut.get("role").isNull()).isTrue();
        assertThat(signedOut.get("version").isNull()).isTrue();
    }

    /**
     * Who is told is worked out on every request: an approved user whom an admin sets back to waiting is not told on
     * her next one, nor once blocked (her sign-in then counts for nothing, as if she had signed out). The answer, which
     * differs by who asks, is never cached.
     */
    @Test
    void anApprovedUserIsNotToldOnceSetBackToWaitingOrBlocked_andTheAnswerIsNeverCached() throws Exception {
        signIn("user");
        HttpResponse<String> approved = browser.get("/api/auth/status");
        assertThat(HttpTestClient.json(approved).path("version").has("builtAt")).isTrue();
        assertThat(approved.headers().firstValue("Cache-Control")).hasValueSatisfying(
                value -> assertThat(value).contains("no-store"));
        String ulla = "/api/admin/users/" + HttpTestClient.json(approved).path("userId").asString();
        HttpTestClient admin = new HttpTestClient(port);
        signIn(admin, "admin");
        try {
            assertThat(admin.send("PATCH", ulla, "{\"status\":\"PENDING\"}").statusCode()).isEqualTo(200);
            JsonNode waiting = status();
            assertThat(waiting.get("role").asString()).isEqualTo("PENDING");
            assertThat(waiting.get("version").isNull()).isTrue();

            assertThat(admin.send("PATCH", ulla, "{\"status\":\"BLOCKED\"}").statusCode()).isEqualTo(200);
            JsonNode blocked = status();
            assertThat(blocked.get("role").isNull()).as("counted as signed out").isTrue();
            assertThat(blocked.get("version").isNull()).isTrue();
        } finally {
            // The made-up users are kept between the tests: approved again, as the others expect her (they fail
            // loudly should this not work, so nothing here hides a failure above).
            admin.send("PATCH", ulla, "{\"status\":\"APPROVED\"}");
        }
    }

    /**
     * An approved user in no campaign may import one, as they may create one: the archive is read (and here found
     * broken) rather than the request refused. A user still waiting for approval may not.
     */
    @Test
    void anApprovedUserInNoCampaignMayImportOne() throws Exception {
        signIn("user");
        assertThat(importArchive().statusCode()).isEqualTo(400);

        signIn("pending");
        assertThat(importArchive().statusCode()).isEqualTo(403);
    }

    private HttpResponse<String> importArchive() throws Exception {
        String boundary = "rrpg-boundary";
        String body = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"c.rrpg.zip\"\r\n"
                + "Content-Type: application/zip\r\n\r\nnot a zip\r\n--" + boundary + "--\r\n";
        page(); // for the XSRF-TOKEN cookie
        String xsrf = browser.cookie("XSRF-TOKEN");
        return browser.send(browser.request("/api/admin/sessions/import")
                        .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                        .header("X-XSRF-TOKEN", xsrf)
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void signingInNeedsTheCsrfToken() throws Exception {
        HttpResponse<String> response = browser.send(browser.request("/api/auth/dev")
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .POST(HttpRequest.BodyPublishers.ofString("as=superadmin")).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(403);
    }

    private HttpResponse<String> signIn(String persona) throws Exception {
        return signIn(browser, persona);
    }

    private HttpResponse<String> signIn(HttpTestClient on, String persona) throws Exception {
        return post(on, "/api/auth/dev", "as=" + URLEncoder.encode(persona, StandardCharsets.UTF_8));
    }

    private HttpResponse<String> post(String path, String form) throws Exception {
        return post(browser, path, form);
    }

    /** Posts the form with the CSRF token of a fresh page, as the browser does. */
    private HttpResponse<String> post(HttpTestClient on, String path, String form) throws Exception {
        Matcher csrf = CSRF.matcher(page(on));
        assertThat(csrf.find()).isTrue();
        String body = (form.isEmpty() ? "" : form + "&") + "_csrf=" + URLEncoder.encode(csrf.group(1),
                StandardCharsets.UTF_8);
        return on.send(on.request(path)
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private String page() throws Exception {
        return page(browser);
    }

    private String page(HttpTestClient on) throws Exception {
        HttpResponse<String> response = on.get("/api/auth/dev");
        assertThat(response.statusCode()).isEqualTo(200);
        return response.body();
    }

    /** The sign-in status, which answers everybody. */
    private JsonNode status() throws Exception {
        HttpResponse<String> response = browser.get("/api/auth/status");
        assertThat(response.statusCode()).isEqualTo(200);
        return HttpTestClient.json(response);
    }
}
