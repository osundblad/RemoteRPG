package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.web.RequestsUnderWay;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A test of the whole application in the Spring context most test classes share, and so with the one database it
 * makes (see {@link TestcontainersConfiguration}): on a server of its own (a random port, for the tests that send
 * requests as a browser or a WebSocket does), with {@link FogChangeRecorder}, {@link BrokerMessageRecorder},
 * {@link CountedSql}, {@link FakeDiscord} (Discord's API, which the campaigns' Discord channels post to),
 * {@link RequestsUnderWay} and MockMvc (its dispatcher servlet as the server's, see {@link MockMvcAsServed}), so that
 * the tests that use them need no context of their own. Spring starts a context, and a database, for every other
 * configuration (other properties, beans or web environment), so a test class keeps to this one unless what it tests
 * cannot be had otherwise.
 * <p>
 * The server and MockMvc share the security filters, so a MockMvc request sends its CSRF token as the app does
 * ({@link MockMvcCsrf#xsrfToken()}): Spring Security's {@code csrf()} would swap the filters' cookie for a token
 * kept in the session, for the server's browsers too.
 * <p>
 * The test classes share the application's memory too: the campaigns each one makes stay, and what runs in the
 * background (fog recalculations, light updates) may still be running when the next class starts. Their browsers have
 * one address, and without a sign-in count as one caller, who may download one archive at a time: a test that
 * downloads one over HTTP waits for its end on the server ({@link RequestsUnderWay#awaitEnded}).
 * <p>
 * The settings only these tests need are its properties rather than in the tests' {@code config/application.yaml},
 * which the development server ({@code ./mvnw spring-boot:test-run}) reads too (see {@code TestSettingsTests}):
 * <ul>
 *     <li>the superadmins of SignInMethodsTests, AdminUsersTests, DisplayNameTests and ControllerEventsHttpTests, so
 *     that those share this
 *     context;</li>
 *     <li>what players may fill a campaign with, small enough for ImageLibraryTests to reach;</li>
 *     <li>the largest library image, small enough for LibraryTests to reach without a large picture.</li>
 * </ul>
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "rrpg.auth.superadmins=nobody.signs.in@example.com, chief@example.com, root@example.com, head@example.com, "
                + "first.head@example.com, events-superadmin@example.com",
        "rrpg.images.player-campaign-limit=25MB",
        "rrpg.library.max-upload=1MB"})
@Import({TestcontainersConfiguration.class, FogChangeRecorder.class, BrokerMessageRecorder.class, CountedSql.class,
        MockMvcAsServed.class, FakeDiscord.class, RequestsUnderWay.class})
@AutoConfigureMockMvc
public @interface ApplicationTest {
}
