package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What a stranger sends to start a sign-in stays out of the server's log, with Google and Discord set up. */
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

    @Test
    void aSignInStillStarts() throws Exception {
        HttpResponse<String> started = new HttpTestClient(port).get("/oauth2/authorization/google");

        assertThat(started.statusCode()).isEqualTo(302);
        assertThat(started.headers().firstValue("Location").orElseThrow())
                .startsWith("https://accounts.google.com/").contains("/login/oauth2/code/google");
    }
}
