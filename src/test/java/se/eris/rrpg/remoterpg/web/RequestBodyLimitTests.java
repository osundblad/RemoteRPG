package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.util.unit.DataSize;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The routes open to anybody take small bodies only (16 KB here), whether or not a body says how large it is; the
 * others take the usual largest body (6 MB here). A path that escapes what never needs escaping is refused first.
 */
class RequestBodyLimitTests {

    private final RequestBodyLimit limit = new RequestBodyLimit(DataSize.ofMegabytes(6), DataSize.ofKilobytes(16),
            new StaticListableBeanFactory().getBeanProvider(RequestMappingHandlerMapping.class));

    @ParameterizedTest
    @CsvSource({"/api/auth/telegram, true", "/api/auth/telegram/start, true", "/oauth2/authorization/google, true",
            "/login/oauth2/code/discord, true", "/api/sessions, true", "/api/sessions/join, true",
            "/api/sessions/invite, true", "/api/sessions/invite/ABCD2345, false", "/api/me/logins, true",
            "/api/sessions/7c9e6679-7425-40de-944b-e07fc1f90ae7/name, false", "/api/me/logins/x, false",
            "/api/generator/projects, false", "/api/sessions/joined, false"})
    void theRoutesOpenToAnybodyAreKnown(String path, boolean open) {
        assertThat(RequestBodyLimit.isOpen(new MockHttpServletRequest("POST", path))).isEqualTo(open);
    }

    private static MockHttpServletRequest body(String path, int bytes) {
        MockHttpServletRequest request = new MockHttpServletRequest("POST", path);
        request.setContentType("application/json");
        request.setContent(new byte[bytes]);
        return request;
    }

    @Test
    void aBodyThatSaysItIsLargerThanAnOpenRouteTakesIsRefused_elsewhereItIsRead() throws Exception {
        MockHttpServletResponse refused = new MockHttpServletResponse();
        AtomicBoolean handled = new AtomicBoolean();

        limit.doFilter(body("/api/sessions/join", 17 * 1024), refused, (_, _) -> handled.set(true));

        assertThat(refused.getStatus()).isEqualTo(413);
        assertThat(refused.getErrorMessage()).isEqualTo("A request may be at most 16 KB");
        assertThat(handled).isFalse();
        limit.doFilter(body("/api/sessions/" + UUID.randomUUID() + "/name", 17 * 1024), new MockHttpServletResponse(),
                (_, _) -> handled.set(true));
        assertThat(handled).isTrue();
        MockHttpServletResponse tooLarge = new MockHttpServletResponse();
        limit.doFilter(body("/api/sessions/" + UUID.randomUUID() + "/name", 7 * 1024 * 1024), tooLarge,
                (_, _) -> { });
        assertThat(tooLarge.getErrorMessage()).isEqualTo("A request may be at most 6 MB");
    }

    @Test
    void aBodyThatDoesNotSayHowLargeItIsStopsBeingReadAtAnOpenRoutesLimit() throws Exception {
        MockHttpServletRequest chunked = new MockHttpServletRequest("POST", "/api/auth/telegram") {
            @Override
            public long getContentLengthLong() {
                return -1;
            }
        };
        chunked.setContent(new byte[17 * 1024]);
        AtomicBoolean read = new AtomicBoolean();

        limit.doFilter(chunked, new MockHttpServletResponse(), (request, _) -> {
            assertThatThrownBy(() -> request.getInputStream().readAllBytes())
                    .isInstanceOf(RequestBodyLimit.TooLarge.class)
                    .hasMessageContaining("larger than 16384 bytes");
            read.set(true);
        });

        assertThat(read).as("the handler read the body").isTrue();
    }

    /**
     * A path that escapes a letter, a digit, - . _ or ~, which Spring would read as the path unescaped while the checks
     * of the path as sent would not (here an open route's limit, which would let 6 MB through), is refused at once.
     */
    @ParameterizedTest
    @ValueSource(strings = {"/api/session%73/join", "/%61pi/sessions/join", "/%41pi/x", "/api/x%2Dy", "/api/x%2ey",
            "/api/x%5Fy", "/api/x%7ey", "/api/x%30", "/api/x%39", "/api/x%5a", "/api/x%7A", "/api/x%6F"})
    void aPathThatEscapesWhatNeedsNoEscapingIsRefused(String path) throws Exception {
        MockHttpServletResponse refused = new MockHttpServletResponse();
        AtomicBoolean handled = new AtomicBoolean();

        limit.doFilter(body(path, 17 * 1024), refused, (_, _) -> handled.set(true));

        assertThat(refused.getStatus()).isEqualTo(400);
        assertThat(refused.getContentType()).isEqualTo("application/json;charset=UTF-8");
        assertThat(refused.getContentAsString()).isEqualTo(
                "{\"status\":400,\"message\":\"A letter, digit, - . _ or ~ in the path is not to be escaped\"}");
        assertThat(handled).isFalse();
    }

    /** What has to be escaped in a path (a space, a letter outside ASCII, a sign) still goes through. */
    @ParameterizedTest
    @ValueSource(strings = {"/api/generator/projects/x/tables/Orc%20names", "/api/generator/projects/x/tables/%C3%A4",
            "/api/x%2Fy", "/api/x%25y", "/api/x%3Ay", "/api/x%40y", "/api/x%5By", "/api/x%60y", "/api/x%7By",
            "/api/x%2", "/api/x%"})
    void aPathThatEscapesWhatItMustGoesThrough(String path) throws Exception {
        AtomicBoolean handled = new AtomicBoolean();

        limit.doFilter(new MockHttpServletRequest("GET", path), new MockHttpServletResponse(),
                (_, _) -> handled.set(true));

        assertThat(handled).isTrue();
    }
}
