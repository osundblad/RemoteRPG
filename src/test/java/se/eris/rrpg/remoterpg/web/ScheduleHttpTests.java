package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import se.eris.rrpg.remoterpg.ApplicationTest;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.MockMvcCsrf.xsrfToken;

/**
 * Planned sessions and calendar feeds through Spring MVC as the app and the calendars ask: a GM's change answers once
 * it is posted (asynchronously), a session downloads as a calendar file, and a feed is fetched by its address alone.
 */
@ApplicationTest
class ScheduleHttpTests {

    @Autowired
    MockMvc mvc;

    private final ObjectMapper json = new ObjectMapper();
    private Cookie[] gm;
    private String schedule;
    private String participantPath;

    @BeforeEach
    void aCampaign() throws Exception {
        MvcResult created = mvc.perform(MockMvcRequestBuilders.post("/api/sessions").with(xsrfToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sessionName\":\"The Haunted Keep\",\"displayName\":\"Morgan\"}"))
                .andReturn();
        gm = created.getResponse().getCookies();
        participantPath = "/api/me/logins/"
                + json.readTree(created.getResponse().getContentAsString()).get("participantId").asString();
        schedule = participantPath + "/schedule";
    }

    /** Sends the request as the GM, and waits for its answer when it comes asynchronously. */
    private MvcResult send(MockHttpServletRequestBuilder request) throws Exception {
        MvcResult started = mvc.perform(request.with(xsrfToken()).cookie(gm)).andReturn();
        if (!started.getRequest().isAsyncStarted()) {
            return started;
        }
        started.getAsyncResult(10_000);
        return mvc.perform(MockMvcRequestBuilders.asyncDispatch(started)).andReturn();
    }

    private JsonNode body(MvcResult result) throws Exception {
        return json.readTree(result.getResponse().getContentAsString());
    }

    @Test
    void theGmPlansASession_whichDownloadsAsACalendarFile() throws Exception {
        Instant start = Instant.now().plus(Duration.ofDays(3)).truncatedTo(ChronoUnit.HOURS);

        MvcResult planned = send(MockMvcRequestBuilders.post(schedule + "/sessions")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"startsAt\":\"" + start + "\",\"minutes\":180,\"timeZone\":\"Europe/Stockholm\","
                        + "\"note\":\"Chapter 3\",\"post\":false}"));

        assertThat(planned.getResponse().getStatus()).isEqualTo(200);
        JsonNode session = body(planned).get("schedule").get("sessions").get(0);
        assertThat(session.get("note").asString()).isEqualTo("Chapter 3");
        assertThat(body(planned).get("posted").isNull()).isTrue();

        MvcResult file = send(MockMvcRequestBuilders.get(schedule + "/sessions/" + session.get("id").asString()
                + "/calendar"));

        assertThat(file.getResponse().getStatus()).isEqualTo(200);
        assertThat(file.getResponse().getContentType()).startsWith("text/calendar");
        assertThat(file.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION)).startsWith("attachment")
                .contains(".ics");
        assertThat(file.getResponse().getContentAsString()).contains("SUMMARY:The Haunted Keep");

        MvcResult home = send(MockMvcRequestBuilders.get("/api/me/schedules"));
        assertThat(body(home)).singleElement().satisfies(row ->
                assertThat(row.get("schedule").get("sessions")).hasSize(1));
    }

    @Test
    void aFeedIsFetchedByItsAddressAlone() throws Exception {
        String path = body(send(MockMvcRequestBuilders.get(participantPath + "/calendar-feed"))).get("path")
                .asString();

        MvcResult fetched = mvc.perform(MockMvcRequestBuilders.get(path)
                .header(HttpHeaders.USER_AGENT, "Google-Calendar-Importer")).andReturn();

        assertThat(fetched.getResponse().getStatus()).isEqualTo(200);
        assertThat(fetched.getResponse().getContentType()).startsWith("text/calendar");
        assertThat(fetched.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-cache");
        assertThat(fetched.getResponse().getContentAsString()).startsWith("BEGIN:VCALENDAR\r\n");
        JsonNode state = body(send(MockMvcRequestBuilders.get(schedule))).get("feed");
        assertThat(state.get("googleCheckedAt").isNull()).isFalse();

        String renewed = body(send(MockMvcRequestBuilders.post(participantPath + "/calendar-feed/new"))).get("path")
                .asString();
        assertThat(renewed).isNotEqualTo(path);
    }

    @Test
    void anUnknownFeedIsNotFound() throws Exception {
        assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/calendar.ics?key=nothing-of-the-sort-here"))
                .andReturn().getResponse().getStatus()).isEqualTo(404);
        assertThat(mvc.perform(MockMvcRequestBuilders.get("/api/calendar.ics")).andReturn().getResponse()
                .getStatus()).isEqualTo(404);
    }

    @Test
    void withoutAnyLoginTheHomePageHasNoSessions() throws Exception {
        MvcResult home = mvc.perform(MockMvcRequestBuilders.get("/api/me/schedules")).andReturn();

        assertThat(home.getResponse().getStatus()).isEqualTo(200);
        assertThat(body(home)).isEmpty();
    }

    @Test
    void anAccountsFeedWantsASignIn() throws Exception {
        assertThat(send(MockMvcRequestBuilders.get("/api/me/calendar-feed")).getResponse().getStatus())
                .isEqualTo(401);
    }
}
