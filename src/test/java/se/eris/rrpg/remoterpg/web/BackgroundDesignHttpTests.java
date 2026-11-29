package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.ApplicationTest;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;

/**
 * A map's background design through Spring MVC as the page sends it: none yet is 204 without a body, a saved one comes
 * back as it was sent.
 */
@ApplicationTest
class BackgroundDesignHttpTests {

    @Autowired
    MockMvc mvc;

    private final ObjectMapper json = new ObjectMapper();

    @Test
    void aMapsDesignIsNoneAtFirst_thenWhatTheGmSaved() throws Exception {
        MvcResult created = mvc.perform(MockMvcRequestBuilders.post("/api/sessions").with(xsrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sessionName\":\"Designs\",\"displayName\":\"Morgan\"}"))
                .andReturn();
        Cookie[] cookies = created.getResponse().getCookies();
        String sessionId = json.readTree(created.getResponse().getContentAsString()).get("sessionId").asString();
        JsonNode board = json.readTree(mvc.perform(MockMvcRequestBuilders.get("/api/sessions/" + sessionId + "/board")
                .cookie(cookies)).andReturn().getResponse().getContentAsString());
        String path = "/api/sessions/" + sessionId + "/maps/" + board.get("maps").get(0).get("id").asString()
                + "/background-design";

        MvcResult none = mvc.perform(MockMvcRequestBuilders.get(path).cookie(cookies)).andReturn();
        assertThat(none.getResponse().getStatus()).isEqualTo(204);
        assertThat(none.getResponse().getContentAsString()).isEmpty();

        String sent = "{\"imageId\":null,\"design\":{\"version\":1,\"features\":[{\"kind\":\"road\"}]}}";
        MvcResult saved = mvc.perform(MockMvcRequestBuilders.put(path).with(xsrfToken()).cookie(cookies)
                .contentType(MediaType.APPLICATION_JSON).content(sent)).andReturn();
        assertThat(saved.getResponse().getStatus()).isEqualTo(204);

        MvcResult read = mvc.perform(MockMvcRequestBuilders.get(path).cookie(cookies)).andReturn();
        assertThat(read.getResponse().getStatus()).isEqualTo(200);
        assertThat(json.readTree(read.getResponse().getContentAsString())).isEqualTo(json.readTree(sent));
    }
}
