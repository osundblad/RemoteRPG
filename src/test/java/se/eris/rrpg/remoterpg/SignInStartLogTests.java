package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.Socket;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What a stranger sends to start a sign-in stays out of the server's log, with Google and Discord set up. */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "GOOGLE_CLIENT_ID=google-test", "GOOGLE_CLIENT_SECRET=google-secret",
        "DISCORD_CLIENT_ID=discord-test", "DISCORD_CLIENT_SECRET=discord-secret"})
@ActiveProfiles("prod")
@ExtendWith(OutputCaptureExtension.class)
class SignInStartLogTests {

    @LocalServerPort
    int port;

    private final String sent = "sent" + UUID.randomUUID().toString().replace("-", "");

    @Test
    void aProviderThereIsNoneOfLeavesNoLine(CapturedOutput output) throws Exception {
        HttpResponse<String> refused = new HttpTestClient(port).get("/oauth2/authorization/" + sent);

        assertThat(refused.statusCode()).isEqualTo(500);
        assertThat(output.getAll()).doesNotContain(sent);
    }

    @Test
    void aParameterThatCannotBeDecodedIsRefused_withoutALine(CapturedOutput output) throws Exception {
        HttpResponse<String> refused = new HttpTestClient(port)
                .get("/oauth2/authorization/google?action=%0A" + sent + "%FF");

        assertThat(refused.statusCode()).isEqualTo(400);
        assertThat(HttpTestClient.json(refused).get("message").asString()).isEqualTo("A parameter could not be read");
        assertThat(output.getAll()).doesNotContain(sent).doesNotContain("Authorization Request failed");
    }

    /** Spring puts the action in the address Google sends back to: too long for a header, if it were let. */
    @Test
    void aLongActionLeavesNoLine_andGoesNowhere(CapturedOutput output) throws Exception {
        HttpResponse<String> started = new HttpTestClient(port)
                .get("/oauth2/authorization/google?action=" + "+".repeat(3000));

        assertThat(started.statusCode()).isEqualTo(302);
        assertThat(started.headers().firstValue("Location").orElseThrow()).contains("/login/oauth2/code/google");
        assertThat(output.getAll()).doesNotContain("HeadersTooLargeException").doesNotContain("Error processing");
    }

    /** Starting a sign-in gives a stranger a session, in which the campaign login a request names is looked for. */
    @Test
    void aCampaignLoginThatCannotBeDecodedIsNone_withoutALine(CapturedOutput output) throws Exception {
        HttpTestClient stranger = new HttpTestClient(port);
        assertThat(stranger.get("/oauth2/authorization/google").statusCode()).isEqualTo(302);

        String answer;
        // Written by hand: java.net.URI takes no such address
        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(5_000);
            socket.getOutputStream().write(("GET /api/me/logins?participant=%zz" + sent
                    + " HTTP/1.1\r\nHost: localhost:" + port + "\r\nCookie: " + stranger.cookieHeader()
                    + "\r\nConnection: close\r\n\r\n")
                    .getBytes(StandardCharsets.ISO_8859_1));
            answer = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.ISO_8859_1))
                    .readLine();
        }

        assertThat(answer).startsWith("HTTP/1.1 200");
        assertThat(output.getAll()).doesNotContain(sent).doesNotContain("Servlet.service()");
    }

    @Test
    void aSignInStillStarts() throws Exception {
        HttpResponse<String> started = new HttpTestClient(port).get("/oauth2/authorization/google");

        assertThat(started.statusCode()).isEqualTo(302);
        assertThat(started.headers().firstValue("Location").orElseThrow())
                .startsWith("https://accounts.google.com/").contains("/login/oauth2/code/google");
    }
}
