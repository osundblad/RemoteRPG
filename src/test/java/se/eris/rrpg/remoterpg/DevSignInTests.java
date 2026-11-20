package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.CookieManager;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The development-only sign-in (see {@link DevSignInConfiguration}), with the settings of its {@code dev-sign-in}
 * profile: each made-up user signs in with the role they are meant to have, and signing out makes a guest again.
 */
@Import({TestcontainersConfiguration.class, DevSignInConfiguration.class})
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "rrpg.auth.require-google-login=true",
        "rrpg.auth.superadmins=superadmin@dev.test",
        "rrpg.dev.sign-in=true"})
class DevSignInTests {

    private static final Pattern CSRF = Pattern.compile("name=\"_csrf\" value=\"([^\"]+)\"");

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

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
        String xsrf = cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
        return http.send(HttpRequest.newBuilder(uri("/api/admin/sessions/import"))
                        .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                        .header("X-XSRF-TOKEN", xsrf)
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void signingInNeedsTheCsrfToken() throws Exception {
        HttpResponse<String> response = http.send(HttpRequest.newBuilder(uri("/api/auth/dev"))
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .POST(HttpRequest.BodyPublishers.ofString("as=superadmin")).build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(403);
    }

    private HttpResponse<String> signIn(String persona) throws Exception {
        return post("/api/auth/dev", "as=" + URLEncoder.encode(persona, StandardCharsets.UTF_8));
    }

    /** Posts the form with the CSRF token of a fresh page, as the browser does. */
    private HttpResponse<String> post(String path, String form) throws Exception {
        Matcher csrf = CSRF.matcher(page());
        assertThat(csrf.find()).isTrue();
        String body = (form.isEmpty() ? "" : form + "&") + "_csrf=" + URLEncoder.encode(csrf.group(1),
                StandardCharsets.UTF_8);
        return http.send(HttpRequest.newBuilder(uri(path))
                        .header("Content-Type", "application/x-www-form-urlencoded")
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private String page() throws Exception {
        HttpResponse<String> response = http.send(HttpRequest.newBuilder(uri("/api/auth/dev")).build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        return response.body();
    }

    private JsonNode status() throws Exception {
        return json.readTree(http.send(HttpRequest.newBuilder(uri("/api/auth/status")).build(),
                HttpResponse.BodyHandlers.ofString()).body());
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }
}
