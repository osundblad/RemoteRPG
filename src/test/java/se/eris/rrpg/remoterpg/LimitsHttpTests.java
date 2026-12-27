package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.service.Limit;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpResponse;
import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

/** The limits as a browser gets them, as production runs (with the sign-in gate and the configured upload sizes). */
@SignInRequiredTest
class LimitsHttpTests {

    @LocalServerPort
    int port;

    @Test
    void whoeverIsNotSignedInReadsEveryLimit() throws Exception {
        HttpResponse<String> read = new HttpTestClient(port).get("/api/limits");

        assertThat(read.statusCode()).isEqualTo(200);
        JsonNode limits = HttpTestClient.json(read);
        assertThat(limits.propertyNames())
                .containsExactlyElementsOf(Arrays.stream(Limit.values()).map(Limit::key).toList());
        // Those of uploads too: what Limit says they are unless configured is what the server's configuration says.
        assertThat(Limit.values()).allSatisfy(limit ->
                assertThat(limits.get(limit.key()).asLong()).as(limit.key()).isEqualTo(limit.byDefault()));
    }
}
