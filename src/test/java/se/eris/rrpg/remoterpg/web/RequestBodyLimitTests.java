package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
 * others take the usual largest body (6 MB here).
 */
class RequestBodyLimitTests {

    private final RequestBodyLimit limit = new RequestBodyLimit(DataSize.ofMegabytes(6), DataSize.ofKilobytes(16),
            new StaticListableBeanFactory().getBeanProvider(RequestMappingHandlerMapping.class));

    @ParameterizedTest
    @CsvSource({"/api/auth/telegram, true", "/api/auth/telegram/start, true", "/oauth2/authorization/google, true",
            "/login/oauth2/code/discord, true", "/api/sessions, true", "/api/sessions/join, true",
            "/api/sessions/invite/ABCD2345, true", "/api/me/logins, true",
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

        limit.doFilter(chunked, new MockHttpServletResponse(), (request, _) ->
                assertThatThrownBy(() -> request.getInputStream().readAllBytes())
                        .isInstanceOf(RequestBodyLimit.TooLarge.class)
                        .hasMessageContaining("larger than 16384 bytes"));
    }
}
