package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.service.Limit;
import tools.jackson.databind.JsonNode;

import java.net.http.HttpResponse;
import java.util.Arrays;
import java.util.stream.Stream;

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
                .containsExactlyElementsOf(Stream.concat(Arrays.stream(Limit.values()).map(Limit::key),
                        Stream.of("campaignTrashDays", "libraryTrashDays")).toList());
        assertThat(limits.get("campaignTrashDays").asLong()).isEqualTo(30);
        assertThat(limits.get("libraryTrashDays").asLong()).isEqualTo(7);
        // Those of uploads too: what Limit says they are unless configured is what the server's configuration says.
        assertThat(Limit.values()).allSatisfy(limit ->
                assertThat(limits.get(limit.key()).asLong()).as(limit.key()).isEqualTo(limit.byDefault()));
    }
}
