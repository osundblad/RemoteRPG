package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What a stranger sends that is refused is answered, and stays out of the server's log, on the running server. */
@SignInRequiredTest
@ExtendWith(OutputCaptureExtension.class)
class RefusedRequestsHttpTests {

    @LocalServerPort
    int port;

    @Test
    void whatIsRefusedStaysOutOfTheLog(CapturedOutput output) throws Exception {
        HttpTestClient stranger = new HttpTestClient(port);
        String sent = "sent" + UUID.randomUUID().toString().replace("-", "");

        HttpResponse<String> tooLong = stranger.post("/api/sessions/join",
                "{\"joinCode\":\"" + sent.repeat(400) + "\",\"displayName\":\"Guest\"}");
        HttpResponse<String> noJson = stranger.post("/api/sessions/join", "{\"" + sent);
        HttpResponse<String> notServed = stranger.send(
                stranger.request("/api/notices").header("Accept", "image/png").GET().build(),
                HttpResponse.BodyHandlers.ofString());

        assertThat(tooLong.statusCode()).isEqualTo(400);
        JsonNode answer = HttpTestClient.json(tooLong);
        assertThat(answer.get("status").asInt()).isEqualTo(400);
        assertThat(noJson.statusCode()).isEqualTo(400);
        assertThat(notServed.statusCode()).isEqualTo(406);
        assertThat(output.getAll()).doesNotContain(sent).doesNotContain("HttpMediaTypeNotAcceptable");
    }
}
