package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalManagementPort;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The management endpoints as docker-compose.yaml sets them up (see {@link DeployScriptTests}): on a port of
 * their own on the loopback, where "connections" tells who has the board open (deploy.sh asks it through connected.sh),
 * while the port Caddy forwards to has no management endpoint at all.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "management.server.port=0",
        "management.server.address=127.0.0.1",
        "management.endpoints.web.exposure.include=health,connections"})
class ManagementPortHttpTests {

    @LocalServerPort
    int port;
    @LocalManagementPort
    int managementPort;

    private final HttpClient client = HttpClient.newHttpClient();

    @Test
    void theManagementPortTellsWhoIsConnected() throws Exception {
        HttpResponse<String> answer = get(managementPort, "/actuator/connections");

        assertThat(answer.statusCode()).isEqualTo(200);
        assertThat(HttpTestClient.json(answer).properties())
                .extracting(entry -> entry.getKey() + "=" + entry.getValue().asInt())
                .containsExactlyInAnyOrder("participants=0", "campaigns=0", "connections=0");
        assertThat(get(managementPort, "/actuator/health").statusCode()).isEqualTo(200);
    }

    /** Which build runs is for approved users only (see AppBuild): "info", which would tell it, is shown nowhere. */
    @Test
    void notEvenTheManagementPortTellsWhichBuildRuns() throws Exception {
        assertThat(get(managementPort, "/actuator/info").statusCode()).isEqualTo(404);
        assertThat(get(port, "/actuator/info").statusCode()).isEqualTo(404);
    }

    @Test
    void thePortCaddyForwardsToHasNoManagementEndpoints() throws Exception {
        assertThat(get(port, "/actuator/connections").statusCode()).isEqualTo(404);
        assertThat(get(port, "/actuator/health").statusCode()).isEqualTo(404);
    }

    private HttpResponse<String> get(int on, String path) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + on + path)).GET().build(),
                HttpResponse.BodyHandlers.ofString());
    }
}
