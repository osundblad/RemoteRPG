package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.FakeDiscord;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;

/**
 * The campaign's Discord channel through Spring MVC as the Campaign page sends it: the requests that wait for Discord
 * answer once it has (asynchronously, out of the campaign's turn), with what it said, or why not.
 */
@ApplicationTest
class DiscordHttpTests {

    @Autowired
    MockMvc mvc;
    @Autowired
    FakeDiscord discord;

    private final ObjectMapper json = new ObjectMapper();
    private Cookie[] gm;
    private String path;
    private String webhookId;

    @BeforeEach
    void aCampaign() throws Exception {
        MvcResult created = mvc.perform(MockMvcRequestBuilders.post("/api/sessions").with(xsrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sessionName\":\"The Haunted Keep\",\"displayName\":\"Morgan\"}"))
                .andReturn();
        gm = created.getResponse().getCookies();
        path = "/api/sessions/" + json.readTree(created.getResponse().getContentAsString()).get("sessionId").asString()
                + "/discord";
        webhookId = FakeDiscord.newWebhookId();
    }

    /** Sends the request, and waits for its answer when it comes asynchronously. */
    private MvcResult send(MockHttpServletRequestBuilder request) throws Exception {
        MvcResult started = mvc.perform(request.with(xsrfToken()).cookie(gm)).andReturn();
        if (!started.getRequest().isAsyncStarted()) {
            return started;
        }
        started.getAsyncResult(10_000);
        return mvc.perform(MockMvcRequestBuilders.asyncDispatch(started))
                .andReturn();
    }

    private MvcResult connect(String link) throws Exception {
        return send(MockMvcRequestBuilders.put(path).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("link", link))));
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString());
    }

    @Test
    void theGmConnectsTestsAndAnnounces_andIsNeverToldTheLink() throws Exception {
        MvcResult connected = connect(FakeDiscord.link(webhookId));

        assertThat(connected.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(connected).get("webhookName").asString()).isEqualTo(FakeDiscord.NAME);
        assertThat(connected.getResponse().getContentAsString()).doesNotContain("tok3n");

        MvcResult tested = send(MockMvcRequestBuilders.post(path + "/test"));
        assertThat(tested.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(tested).get("posted").asBoolean()).isTrue();

        MvcResult announced = send(MockMvcRequestBuilders.post(path + "/announce"));
        assertThat(body(announced).get("posted").asBoolean()).isTrue();
        assertThat(discord.posted(webhookId)).hasSize(2);

        MvcResult options = send(MockMvcRequestBuilders.put(path + "/options").contentType(MediaType.APPLICATION_JSON)
                .content("{\"handouts\":false}"));
        assertThat(body(options).get("options").get("handouts").asBoolean()).isFalse();
        assertThat(body(options).get("options").get("turnPings").asBoolean()).isTrue();

        MvcResult read = send(MockMvcRequestBuilders.get(path));
        assertThat(body(read).get("connected").asBoolean()).isTrue();
        assertThat(read.getResponse().getContentAsString()).doesNotContain("tok3n");

        MvcResult disconnected = send(MockMvcRequestBuilders.delete(path));
        assertThat(body(disconnected).get("connected").asBoolean()).isFalse();
    }

    @Test
    void aWebhookDiscordDoesNotKnowIsRefusedWithWhy() throws Exception {
        discord.answerNext(webhookId, 404, "{\"code\":10015}");

        MvcResult refused = connect(FakeDiscord.link(webhookId));

        assertThat(refused.getResponse().getStatus()).isEqualTo(400);
        assertThat(refused.getResponse().getContentAsString()).contains("Discord doesn't know this webhook");
    }

    @Test
    void aLinkThatIsNoWebhookIsRefusedAtOnce() throws Exception {
        MvcResult refused = connect("https://example.com/hook");

        assertThat(refused.getRequest().isAsyncStarted()).isFalse();
        assertThat(refused.getResponse().getStatus()).isEqualTo(400);
        assertThat(refused.getResponse().getContentAsString()).contains("That isn't a Discord webhook link");
    }
}
