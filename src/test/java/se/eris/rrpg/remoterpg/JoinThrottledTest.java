package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A test of guessing join codes, on a server of its own (a random port) whose limit of wrong codes is low enough to
 * reach: three per browser within an hour. Every browser comes from the same address here, configured as shared (as
 * Docker Desktop's gateway is in production), so a browser is counted by its cookie or by who it is known as, not by
 * its address. The test classes with it share one context and database.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "rrpg.join.max-failures=3", "rrpg.join.window=1h",
        "rrpg.join.shared-addresses=127.0.0.1,0:0:0:0:0:0:0:1"})
@Import(TestcontainersConfiguration.class)
public @interface JoinThrottledTest {
}
