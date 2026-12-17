package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.HttpTestClient;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Text coming in may not hold the character NUL, which the database cannot store: a request with it in its JSON or
 * in a parameter is refused as a bad request, not failed on the way to the database.
 */
@ApplicationTest
class TextWithoutNulHttpTests {

    @LocalServerPort
    int port;
    @Autowired
    JsonMapper json;

    private HttpTestClient browser;

    @BeforeEach
    void newBrowser() {
        browser = new HttpTestClient(port);
    }

    private String newCampaign(String name) throws Exception {
        HttpResponse<String> created = browser.post("/api/sessions",
                "{\"sessionName\":\"" + name + "\",\"displayName\":\"Morgan\"}");
        return created.statusCode() == 200 ? HttpTestClient.json(created).get("joinCode").asString()
                : String.valueOf(created.statusCode());
    }

    @Test
    void aCampaignNamedWithANulIsRefused() throws Exception {
        assertThat(newCampaign("Up\\u0000loads")).isEqualTo("400");
    }

    @Test
    void aSearchForPicturesWithANulIsRefused() throws Exception {
        String joinCode = newCampaign("Pictures");
        HttpTestClient guest = new HttpTestClient(port);
        assertThat(guest.post("/api/sessions/join", "{\"joinCode\":\"" + joinCode + "\",\"displayName\":\"Pat\"}")
                .statusCode()).isEqualTo(200);

        assertThat(guest.get("/api/library/images?name=ab").statusCode()).isEqualTo(200);
        assertThat(guest.get("/api/library/images?name=a%00b").statusCode()).isEqualTo(400);
    }

    /** The app's mapper reads all JSON coming in (request bodies, STOMP commands, imports): its text and keys. */
    @Test
    void theAppsJsonHoldsNoNul() {
        assertThat(json.readValue("[\"a\",\"b\"]", new TypeReference<List<String>>() { })).containsExactly("a", "b");

        assertThatThrownBy(() -> json.readValue("\"a\\u0000\"", String.class)).hasMessageContaining("NUL");
        assertThatThrownBy(() -> json.readValue("[\"a\\u0000\"]", new TypeReference<List<String>>() { }))
                .hasMessageContaining("NUL");
        assertThatThrownBy(() -> json.readValue("{\"a\\u0000\":1}", new TypeReference<Map<String, Integer>>() { }))
                .hasMessageContaining("NUL");
        assertThatThrownBy(() -> json.readValue("{\"name\":\"a\\u0000\"}", Named.class)).hasMessageContaining("NUL");
    }

    record Named(String name) {
    }
}
