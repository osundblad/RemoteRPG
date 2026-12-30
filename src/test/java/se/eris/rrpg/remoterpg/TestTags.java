package se.eris.rrpg.remoterpg;

/**
 * The tags ({@link org.junit.jupiter.api.Tag}) the tests are chosen by, as in
 * {@code ./mvnw test -DexcludedGroups='docker | slow'}. A test without {@link #SPRING} and {@link #DOCKER} is pure: it
 * needs neither the app nor a container. {@link TestTagsTests} checks that those that need one say so.
 */
public final class TestTags {

    /** Starts the application, or a part of it, with Spring Boot. */
    public static final String SPRING = "spring";
    /** Needs Docker: Testcontainers, or the {@code docker} command. */
    public static final String DOCKER = "docker";
    /** Takes about five seconds or more in every run of the CI, where it runs all the same. */
    public static final String SLOW = "slow";
    /** Is left out in the CI: put on a test with {@link LocalOnly}, which does that too. */
    public static final String LOCAL_ONLY = "local-only";

    private TestTags() {
    }
}
