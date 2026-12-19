package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

import java.net.http.HttpResponse;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The server of the {@code dev} profile, as {@code npm run dev:local} runs it. The browser sends it every cookie of
 * localhost, whatever other project on whatever port set it, so it takes request headers larger than Tomcat's 8 KB:
 * past that every request of the API failed (400) while the page itself, from Angular's server, loaded.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("dev")
class DevProfileHttpTests {

    @LocalServerPort
    int port;

    /** A Cookie header of about the length asked for, made of cookies another project could have set. */
    private static String cookies(int length) {
        return IntStream.range(0, length / 210)
                .mapToObj(i -> "other" + i + "=" + "x".repeat(200))
                .collect(Collectors.joining("; "));
    }

    private int statusWith(String cookieHeader) throws Exception {
        HttpTestClient browser = new HttpTestClient(port);
        return browser.send(browser.request("/api/auth/status").header("Cookie", cookieHeader).build(),
                HttpResponse.BodyHandlers.discarding()).statusCode();
    }

    @Test
    void takesTheCookiesOfOtherLocalProjects_beyondTomcatsUsualLimit() throws Exception {
        assertThat(statusWith(cookies(12_000))).isEqualTo(200);
        assertThat(statusWith(cookies(40_000))).isEqualTo(200);
    }

    @Test
    void stillHasALimit() throws Exception {
        assertThat(statusWith(cookies(80_000))).isEqualTo(400);
    }
}
