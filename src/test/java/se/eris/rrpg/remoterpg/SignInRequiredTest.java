package se.eris.rrpg.remoterpg;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A test of the application on a server of its own (a random port), as production runs it: hosting a campaign needs a
 * sign-in, and Telegram's sign-in is offered (with a made-up bot token). The test classes with it share one context and
 * database, apart from those of {@link ApplicationTest}.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"rrpg.auth.require-sign-in=true", "rrpg.auth.telegram.bot-token=123456:test-secret"})
@Import(TestcontainersConfiguration.class)
public @interface SignInRequiredTest {
}
