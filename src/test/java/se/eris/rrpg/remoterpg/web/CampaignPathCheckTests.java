package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.HandlerMapping;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A campaign's id in a path is let through only as the campaign's turn reads it from the path; another spelling that
 * Spring reads as the same id is refused.
 */
class CampaignPathCheckTests {

    private static final String ID = "0a2b3c4d-0e1f-4a2b-8c3d-0e1f2a3b4c5d";

    private final CampaignPathCheck check = new CampaignPathCheck();

    /** A request for the path, whose {sessionId} Spring read as {@code sessionId}. */
    private static MockHttpServletRequest request(String path, String sessionId) {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", path);
        request.setAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE, Map.of("sessionId", sessionId));
        return request;
    }

    @ParameterizedTest
    @CsvSource({
            "/api/sessions/" + ID + "/name, " + ID,
            "/api/sessions/0A2B3C4D-0E1F-4A2B-8C3D-0E1F2A3B4C5D/name, 0A2B3C4D-0E1F-4A2B-8C3D-0E1F2A3B4C5D",
            "/api/admin/sessions/" + ID + ", " + ID})
    void theIdAsItIsWrittenGoesThrough(String path, String sessionId) {
        assertThat(check.preHandle(request(path, sessionId), new MockHttpServletResponse(), new Object())).isTrue();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "/api/sessions/a2b3c4d-e1f-4a2b-8c3d-e1f2a3b4c5d/name | a2b3c4d-e1f-4a2b-8c3d-e1f2a3b4c5d",
            "/api/sessions/%30a2b3c4d-0e1f-4a2b-8c3d-0e1f2a3b4c5d/name | " + ID,
            "/api/sessions/%20" + ID + "/name | ' " + ID + "'",
            "/api/sessions/" + ID + ";x/name | " + ID,
            "/api/admin/sessions/a2b3c4d-e1f-4a2b-8c3d-e1f2a3b4c5d | a2b3c4d-e1f-4a2b-8c3d-e1f2a3b4c5d"})
    void anotherSpellingIsNotFound(String path, String sessionId) {
        assertThatThrownBy(() -> check.preHandle(request(path, sessionId), new MockHttpServletResponse(),
                new Object()))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        refused -> assertThat(refused.getStatusCode().value()).isEqualTo(404));
    }

    @Test
    void aRouteWithoutACampaignGoesThrough() {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/api/generator/projects/x/tables/y");
        request.setAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE, Map.of("projectId", "x"));

        assertThat(check.preHandle(request, new MockHttpServletResponse(), new Object())).isTrue();
        assertThat(check.preHandle(new MockHttpServletRequest("GET", "/api/me"), new MockHttpServletResponse(),
                new Object())).isTrue();
    }
}
