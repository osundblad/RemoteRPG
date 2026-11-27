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
 * starts (see {@link TestcontainersConfiguration}): with {@link FogChangeRecorder}, {@link CountedSql} and MockMvc
 * (its dispatcher servlet as the server's, see {@link MockMvcAsServed}), so that the tests that use them need no
 * context of their own. Spring starts a context, and a Postgres container,
 * for every other configuration (other properties, beans or web environment), so a test class keeps to this one
 * unless what it tests cannot be had otherwise.
 * <p>
 * The test classes share the application's memory too: the campaigns each one makes stay, and what runs in the
 * background (fog recalculations, light updates) may still be running when the next class starts.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest
@Import({TestcontainersConfiguration.class, FogChangeRecorder.class, CountedSql.class, MockMvcAsServed.class})
@AutoConfigureMockMvc
public @interface ApplicationTest {
}
