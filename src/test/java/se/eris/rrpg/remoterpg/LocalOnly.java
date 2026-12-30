package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.condition.DisabledIfEnvironmentVariable;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * A test that runs on a developer's computer only, not in the CI (GitHub sets {@code CI=true} there). What it checks
 * can break without the CI noticing, so each says in {@link #value} why it is worth that.
 */
@Target({ElementType.TYPE, ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
@Documented
@Tag(TestTags.LOCAL_ONLY)
@DisabledIfEnvironmentVariable(named = "CI", matches = "true", disabledReason = "runs on a developer's computer only")
public @interface LocalOnly {

    /** Why it does not run in the CI. */
    String value();
}
