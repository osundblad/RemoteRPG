package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpResponse;
import java.util.Collections;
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

    private HttpResponse<String> get(String path, String header, String value) throws Exception {
        HttpTestClient stranger = new HttpTestClient(port);
        return stranger.send(stranger.request(path).header(header, value).GET().build(),
                HttpResponse.BodyHandlers.ofString());
    }

    /** Spring would log that it has no answer such a caller takes, with the stack trace. */
    @Test
    void whoTakesNoJsonIsToldInJsonAllTheSame_withoutALine(CapturedOutput output) throws Exception {
        HttpResponse<String> refused = get("/api/calendar.ics?key=none", "Accept", "image/png");

        assertThat(refused.statusCode()).isEqualTo(404);
        assertThat(refused.headers().firstValue("Content-Type")).hasValue("application/json");
        assertThat(HttpTestClient.json(refused).get("status").asInt()).isEqualTo(404);
        assertThat(output.getAll()).doesNotContain("Failure in @ExceptionHandler");
    }

    @ParameterizedTest
    @ValueSource(strings = {"/x/WEB-INF/", "/url:"})
    void aPathThatIsNeverServedLeavesNoLine(String start, CapturedOutput output) throws Exception {
        String sent = "sent" + UUID.randomUUID().toString().replace("-", "");

        assertThat(get(start + sent, "Accept", "*/*").statusCode()).isEqualTo(404);

        assertThat(output.getAll()).doesNotContain(sent);
    }

    @Test
    void manyLanguagesLeaveNoLine(CapturedOutput output) throws Exception {
        get("/api/calendar.ics?key=none", "Accept-Language", String.join(",", Collections.nCopies(11, "en")));

        assertThat(output.getAll()).doesNotContain("maxLocaleCount");
    }

    /** Tomcat would log the parameter, its line breaks too, and the stack trace. */
    @Test
    void aParameterThatCannotBeDecodedStaysOutOfTheLogToo(CapturedOutput output) throws Exception {
        String sent = "sent" + UUID.randomUUID().toString().replace("-", "");

        HttpResponse<String> refused = new HttpTestClient(port).get("/api/sessions/invite?code=%0A" + sent + "%FF");

        assertThat(refused.statusCode()).isEqualTo(400);
        assertThat(HttpTestClient.json(refused).get("message").asString()).isEqualTo("A parameter could not be read");
        assertThat(output.getAll()).doesNotContain(sent).doesNotContain("InvalidParameterException");
    }
}
