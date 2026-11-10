package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.CookieManager;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Without the Google gate every game master is the one local owner of table projects. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class GeneratorHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private final CookieManager cookies = new CookieManager();
    private final HttpClient http = HttpClient.newBuilder().cookieHandler(cookies).build();

    private String xsrf() throws Exception {
        http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/auth/status")).build(),
                HttpResponse.BodyHandlers.discarding());
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals("XSRF-TOKEN")).findFirst().orElseThrow().getValue();
    }

    private HttpResponse<String> post(String path, String body) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                        .header("Content-Type", "application/json")
                        .header("X-XSRF-TOKEN", xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> get(String path) throws Exception {
        return http.send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + path)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    @Test
    void aGameMasterCreatesAndRollsATable() throws Exception {
        assertThat(get("/api/generator/projects").statusCode()).isEqualTo(401);
        assertThat(post("/api/sessions", "{\"sessionName\":\"Gen\",\"displayName\":\"GM\"}").statusCode())
                .isEqualTo(200);

        JsonNode mine = json.readTree(get("/api/generator/projects").body());
        assertThat(mine.get("canOwn").asBoolean()).isTrue();

        String name = "Http " + UUID.randomUUID();
        HttpResponse<String> created = post("/api/generator/projects",
                "{\"name\":\"" + name + "\",\"description\":\"\",\"isPublic\":true}");
        assertThat(created.statusCode()).isEqualTo(200);
        JsonNode project = json.readTree(created.body());
        assertThat(project.get("isPublic").asBoolean()).isTrue();
        String id = project.get("id").asString();

        assertThat(post("/api/generator/projects/" + id + "/tables", "{\"name\":\"färg\"}").statusCode())
                .isEqualTo(200);
        HttpResponse<String> bad = post("/api/generator/projects/" + id + "/tables", "{\"name\":\"bad-name\"}");
        assertThat(bad.statusCode()).isEqualTo(400);
        assertThat(json.readTree(bad.body()).get("message").asString()).contains("letters, digits and _");
        HttpResponse<String> table = get("/api/generator/projects/" + id + "/tables/f%C3%A4rg");
        assertThat(table.statusCode()).isEqualTo(200);
        assertThat(json.readTree(table.body()).get("table").get("name").asString()).isEqualTo("färg");

        HttpResponse<String> rolled = post("/api/generator/projects/" + id + "/roll",
                "{\"table\":\"färg\",\"times\":3}");
        assertThat(rolled.statusCode()).isEqualTo(200);
        assertThat(json.readTree(rolled.body()).size()).isEqualTo(3);

        assertThat(post("/api/generator/projects/" + id + "/forms",
                "{\"name\":\"orc npc.yaml\",\"content\":\"type: NPC\\nname: ${1 + 1}\"}").statusCode())
                .isEqualTo(200);
        HttpResponse<String> form = get("/api/generator/projects/" + id + "/forms/orc%20npc.yaml");
        assertThat(form.statusCode()).isEqualTo(200);
        assertThat(json.readTree(form.body()).get("warnings").size()).isZero();
        HttpResponse<String> filled = post("/api/generator/projects/" + id + "/forms/orc%20npc.yaml/roll",
                "{\"times\":2}");
        assertThat(filled.statusCode()).isEqualTo(200);
        assertThat(json.readTree(filled.body()).get(1).asString()).isEqualTo("type: NPC\nname: 2");
    }
}
