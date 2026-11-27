package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.session.autoconfigure.SessionAutoConfiguration;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.boot.web.context.servlet.AnnotationConfigServletWebApplicationContext;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.session.web.http.CookieSerializer;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.MatchResult;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Production's session cookie is a {@code __Host-} cookie, so neither a sibling subdomain nor a plain-HTTP response can
 * plant a session in a browser (see SessionLogin): docker-compose.yaml sets its name, and makes it Secure, through the
 * app's environment. The tests run without Compose, so here Spring Boot's session setup is given the app's settings
 * files with the production profile, and on top of them the environment Compose gives the app (and the profile its env
 * file names), on an embedded server's terms (as production runs; a test's mock server would take the cookie's
 * settings from the servlet container instead). A path or domain for the cookie in the settings files fails here.
 */
class SessionCookieTests {

    /** The settings of the session cookie in docker-compose.yaml's app environment, as {@code NAME: "value"}. */
    private static final Pattern SETTING = Pattern.compile(
            "^\\s+(SERVER_SERVLET_SESSION_COOKIE_\\w+):\\s*\"?([^\"\\s]*)\"?\\s*$", Pattern.MULTILINE);
    /** A property source of the environment's kind: Spring Boot reads its names as it reads the environment's. */
    private static final String ENVIRONMENT = "compose-" + StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME;

    @Test
    void productionsSessionCookieIsAHostCookie() throws IOException {
        Map<String, Object> compose = SETTING.matcher(Files.readString(Path.of("docker-compose.yaml"))).results()
                .collect(Collectors.toMap(match -> match.group(1), (MatchResult match) -> match.group(2)));
        assertThat(compose).containsEntry("SERVER_SERVLET_SESSION_COOKIE_NAME", "__Host-SESSION")
                .containsEntry("SERVER_SERVLET_SESSION_COOKIE_SECURE", "true");
        Map<String, Object> environment = new HashMap<>(compose);
        environment.put("SPRING_PROFILES_ACTIVE", "prod");

        new WebApplicationContextRunner(AnnotationConfigServletWebApplicationContext::new)
                .withConfiguration(AutoConfigurations.of(SessionAutoConfiguration.class))
                .withInitializer(context -> context.getEnvironment().getPropertySources()
                        .addFirst(new SystemEnvironmentPropertySource(ENVIRONMENT, environment)))
                .withInitializer(new ConfigDataApplicationContextInitializer())
                .run(context -> {
                    // The settings files were read, the production profile's too
                    assertThat(context.getEnvironment().getActiveProfiles()).containsExactly("prod");
                    assertThat(context.getEnvironment().getProperty("rrpg.auth.require-sign-in")).isEqualTo("true");
                    assertThat(context.getEnvironment().getProperty("server.servlet.session.timeout"))
                            .isEqualTo("30m");
                    MockHttpServletResponse response = new MockHttpServletResponse();
                    context.getBean(CookieSerializer.class).writeCookieValue(
                            new CookieSerializer.CookieValue(new MockHttpServletRequest(), response, "id"));

                    assertThat(response.getHeader("Set-Cookie")).startsWith("__Host-SESSION=")
                            .contains("; Path=/;").contains("; Secure").contains("; HttpOnly")
                            .doesNotContainIgnoringCase("domain");
                });
    }
}
