package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.web.RequestsUnderWay;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A test of the application on a server of its own (a random port), as production runs it: hosting a campaign needs a
 * sign-in, with superadmins (the first one never signs in: a test may rely on there being no user with that email),
 * and Telegram's sign-in is offered (with a made-up bot token, whose messages go to a closed port here,
 * never to Telegram). The test classes with it share one context and database, apart from those of
 * {@link ApplicationTest}.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Documented
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"rrpg.auth.require-sign-in=true",
                "rrpg.auth.superadmins=nobody.signs.in@example.com, superadmin@example.com",
                "rrpg.auth.telegram.bot-token=123456:test-secret",
                "rrpg.auth.telegram.api-url=http://127.0.0.1:9"})
@Import({TestcontainersConfiguration.class, RequestsUnderWay.class})
public @interface SignInRequiredTest {
}
