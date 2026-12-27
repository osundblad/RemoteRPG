package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.dto.GeneratorRollRequest;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Without the Google gate every game master is the one local owner of table projects. */
@ApplicationTest
class GeneratorHttpTests {

    @LocalServerPort
    int port;

    private final ObjectMapper json = new ObjectMapper();
    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    private HttpResponse<String> post(String path, String body) throws Exception {
        return browser.post(path, body);
    }

    private HttpResponse<String> get(String path) throws Exception {
        return browser.get(path);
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

    @Test
    void anUndecidedFileIsUploadedAgainAsTheUserSays() throws Exception {
        assertThat(post("/api/sessions", "{\"sessionName\":\"Gen\",\"displayName\":\"GM\"}").statusCode())
                .isEqualTo(200);
        String id = json.readTree(post("/api/generator/projects",
                "{\"name\":\"Upload " + UUID.randomUUID() + "\",\"description\":\"\",\"isPublic\":false}").body())
                .get("id").asString();
        String list = "{\"tables\": [\"a\"]}";

        JsonNode first = json.readTree(upload(id, "list.json", list, null).body());
        assertThat(first.get("undecided").get(0).get("file").asString()).isEqualTo("list.json");
        assertThat(first.get("added")).isEmpty();

        HttpResponse<String> second = upload(id, "list.json", list, "formFiles=list.json");
        assertThat(second.statusCode()).isEqualTo(200);
        JsonNode result = json.readTree(second.body());
        assertThat(result.get("undecided")).isEmpty();
        assertThat(result.get("added").get(0).asString()).isEqualTo("list.json");
        assertThat(json.readTree(get("/api/generator/projects/" + id + "/forms").body()).get(0).get("name").asString())
                .isEqualTo("list.json");
    }

    @Test
    void refusesARollWithMoreVariablesOrParametersThanAnyoneTypes() throws Exception {
        assertThat(post("/api/sessions", "{\"sessionName\":\"Limits\",\"displayName\":\"GM\"}").statusCode())
                .isEqualTo(200);
        String id = json.readTree(post("/api/generator/projects",
                "{\"name\":\"Limits " + UUID.randomUUID() + "\",\"description\":\"\",\"isPublic\":false}").body())
                .get("id").asString();
        assertThat(post("/api/generator/projects/" + id + "/tables", "{\"name\":\"t\"}").statusCode())
                .isEqualTo(200);
        String roll = "/api/generator/projects/" + id + "/roll";

        String variables = "a=1, ".repeat(GeneratorRollRequest.MAX_TEXT / 5);
        assertThat(post(roll, json.writeValueAsString(new GeneratorRollRequest("t", 1, null, variables)))
                .statusCode()).isEqualTo(200);
        assertThat(post(roll, json.writeValueAsString(new GeneratorRollRequest("t", 1, null, variables + "b=2")))
                .statusCode()).isEqualTo(400);

        List<String> parameters = Collections.nCopies(GeneratorRollRequest.MAX_PARAMETERS + 1, "x=1");
        assertThat(post(roll, json.writeValueAsString(new GeneratorRollRequest("t", 1, parameters, null)))
                .statusCode()).isEqualTo(400);
        assertThat(post(roll, json.writeValueAsString(new GeneratorRollRequest("t", 1,
                List.of("x=" + "1".repeat(GeneratorRollRequest.MAX_TEXT)), null))).statusCode()).isEqualTo(400);
    }

    /** Uploads one file; {@code kind} is an extra form field like {@code formFiles=list.json}, or null. */
    private HttpResponse<String> upload(String projectId, String fileName, String content, String kind)
            throws Exception {
        String boundary = "b0undary";
        StringBuilder body = new StringBuilder("--" + boundary + "\r\n"
                + "Content-Disposition: form-data; name=\"files\"; filename=\"" + fileName + "\"\r\n"
                + "Content-Type: application/json\r\n\r\n" + content + "\r\n");
        if (kind != null) {
            String[] field = kind.split("=", 2);
            body.append("--").append(boundary).append("\r\n")
                    .append("Content-Disposition: form-data; name=\"").append(field[0]).append("\"\r\n\r\n")
                    .append(field[1]).append("\r\n");
        }
        body.append("--").append(boundary).append("--\r\n");
        return browser.send(browser.request("/api/generator/projects/" + projectId + "/tables/upload")
                        .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                        .header("X-XSRF-TOKEN", browser.xsrf())
                        .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    /** The table is read by the route itself, once there is a place for it. */
    @Test
    void savesATable_butReadsNoneThatHoldsTooMuch() throws Exception {
        post("/api/sessions", "{\"sessionName\":\"Gen\",\"displayName\":\"GM\"}");
        String id = json.readTree(post("/api/generator/projects", "{\"name\":\"Http " + UUID.randomUUID()
                + "\",\"description\":\"\",\"isPublic\":false}").body()).get("id").asString();
        String tables = "/api/generator/projects/" + id + "/tables";
        post(tables, "{\"name\":\"loot\"}");
        String table = tables + "/loot";

        HttpResponse<String> saved = browser.send("PUT", table, "{\"name\":\"loot\",\"entries\":[{\"result\":\"sv\u00e4rd\"}]}");
        assertThat(saved.statusCode()).isEqualTo(200);
        assertThat(json.readTree(get(table).body()).at("/table/entries/0/result").asString()).isEqualTo("sv\u00e4rd");

        refused(browser.send("PUT", table, "{\"entries\":[" + "{},".repeat(1_000_000) + "{}]}"), "The table holds too much");
        refused(browser.send("PUT", table, "{\"entries\":3}"), "Not in the table format");
        refused(browser.send("PUT", table, "{\"entries\":["), "Not in the table format");
        refused(browser.send("PUT", table, "null"), "No table");
        assertThat(json.readTree(get(table).body()).at("/table/entries").size()).isEqualTo(1);
    }

    private void refused(HttpResponse<String> answer, String why) {
        assertThat(answer.statusCode()).as(why).isEqualTo(400);
        assertThat(json.readTree(answer.body()).get("message").asString()).contains(why);
    }
}
