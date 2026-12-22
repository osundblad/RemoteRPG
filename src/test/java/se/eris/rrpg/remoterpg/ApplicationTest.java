package se.eris.rrpg.remoterpg;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A test of the whole application in the Spring context most test classes share, and so with the one database it
 * makes (see {@link TestcontainersConfiguration}): on a server of its own (a random port, for the tests that send
 * requests as a browser or a WebSocket does), with {@link FogChangeRecorder}, {@link BrokerMessageRecorder},
 * {@link CountedSql}, {@link FakeDiscord} (Discord's API, which the campaigns' Discord channels post to) and MockMvc (its
 * dispatcher servlet as the server's, see {@link MockMvcAsServed}), so that the
 * tests that use them need no context of their own. Spring starts a context, and a database, for every other
 * configuration (other properties, beans or web environment), so a test class keeps to this one unless what it tests
 * cannot be had otherwise.
 * <p>
 * The server and MockMvc share the security filters, so a MockMvc request sends its CSRF token as the app does
 * ({@link MockMvcCsrf#xsrfToken()}): Spring Security's {@code csrf()} would swap the filters' cookie for a token
 * kept in the session, for the server's browsers too.
 * <p>
 * The test classes share the application's memory too: the campaigns each one makes stay, and what runs in the
 * background (fog recalculations, light updates) may still be running when the next class starts.
 * <p>
 * The settings only these tests need are its properties rather than in the tests' {@code config/application.yaml},
 * which the development server ({@code ./mvnw spring-boot:test-run}) reads too (see {@code TestSettingsTests}):
 * <ul>
 *     <li>the superadmins of SignInMethodsTests, AdminUsersTests and DisplayNameTests, so that those share this
 *     context; the first one never signs in, as the first superadmin's sign-in is given every campaign without an
 *     owner, and the shared database holds those of every test class;</li>
 *     <li>what players may fill a campaign with, small enough for ImageLibraryTests to reach;</li>
 *     <li>the largest library image, small enough for LibraryTests to reach without a large picture;</li>
 *     <li>the server's address, the machine's own only (the tests reach it as localhost), so that no other program
 *     on the network, nor one listening on another of the machine's addresses with the same port, takes the tests'
 *     requests or sends its own (see TestServerAddressHttpTests).</li>
 * </ul>
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "rrpg.auth.superadmins=nobody.signs.in@example.com, chief@example.com, root@example.com, head@example.com, "
                + "first.head@example.com",
        "rrpg.images.player-campaign-limit=25MB",
        "rrpg.library.max-upload=1MB",
        "server.address=127.0.0.1"})
@Import({TestcontainersConfiguration.class, FogChangeRecorder.class, BrokerMessageRecorder.class, CountedSql.class,
        MockMvcAsServed.class, FakeDiscord.class})
@AutoConfigureMockMvc
public @interface ApplicationTest {
}
