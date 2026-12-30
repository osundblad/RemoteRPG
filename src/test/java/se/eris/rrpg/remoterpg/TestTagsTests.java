package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.DisabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.platform.commons.support.AnnotationSupport;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.annotation.MergedAnnotations;
import org.springframework.core.annotation.MergedAnnotations.SearchStrategy;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The tests that need the app or Docker are tagged so ({@link TestTags}): one without the tag would run, and fail,
 * where those are left out.
 */
class TestTagsTests {

    private static final Path TESTS = Path.of("src/test/java");
    /** What starts a container in a test's code, or runs Docker's command; the names alone are used without it too. */
    private static final Pattern USES_DOCKER = Pattern.compile("\\bMigrationDatabase\\b|\\bSharedPostgres\\b"
            + "|\\badaptedCaddyfile\\("
            + "|\\bnew (PostgreSQL|Generic)Container\\b|\\bDockerClientFactory\\.instance\\b|List\\.of\\(\"docker\"");

    @Test
    void whatStartsTheAppIsTaggedSpring() {
        assertThat(testsThat(TestTagsTests::startsTheApp)).hasSizeGreaterThan(200)
                .allSatisfy(test -> assertThat(tags(test)).as(test.getName()).contains(TestTags.SPRING));
    }

    @Test
    void whatNeedsDockerIsTaggedDocker() {
        assertThat(testsThat(test -> hasTheAppsDatabase(test) || usesDocker(source(test)))).hasSizeGreaterThan(200)
                .allSatisfy(test -> assertThat(tags(test)).as(test.getName()).contains(TestTags.DOCKER));
    }

    @Test
    void aLocalOnlyTestIsTaggedSo_andLeftOutInTheCi() {
        assertThat(tags(LocalOnly.class)).containsExactly(TestTags.LOCAL_ONLY);
        assertThat(LocalOnly.class.getAnnotation(DisabledIfEnvironmentVariable.class))
                .satisfies(left -> assertThat(left.named()).isEqualTo("CI"))
                .satisfies(left -> assertThat("true").matches(left.matches()));
    }

    @ParameterizedTest
    @ValueSource(strings = {"MigrationDatabase.at(\"1\")", "SharedPostgres.container()",
            "new PostgreSQLContainer(IMAGE)", "new GenericContainer<>(image)", "DockerClientFactory.instance().client()",
            "new ArrayList<>(List.of(\"docker\"))", "LogRetentionTests.adaptedCaddyfile()"})
    void theCheckFindsWhatNeedsDocker(String code) {
        assertThat(usesDocker(code)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"TestcontainersConfiguration.POSTGRES.getVersionPart()", "bin.resolve(\"docker\")"})
    void theCheckLeavesOutWhatOnlyNamesIt(String code) {
        assertThat(usesDocker(code)).isFalse();
    }

    private static boolean usesDocker(String code) {
        return USES_DOCKER.matcher(code).find();
    }

    private static boolean startsTheApp(Class<?> test) {
        return annotations(test).isPresent(SpringBootTest.class);
    }

    private static boolean hasTheAppsDatabase(Class<?> test) {
        return annotations(test).stream(Import.class)
                .flatMap(imported -> Arrays.stream(imported.getClassArray("value")))
                .anyMatch(TestcontainersConfiguration.class::equals);
    }

    private static MergedAnnotations annotations(Class<?> test) {
        return MergedAnnotations.from(test, SearchStrategy.TYPE_HIERARCHY);
    }

    /** Those of the class, its own and those its annotations bring, as JUnit reads them. */
    private static Set<String> tags(Class<?> test) {
        return AnnotationSupport.findRepeatableAnnotations(test, Tag.class).stream()
                .map(Tag::value)
                .collect(Collectors.toSet());
    }

    /** The test classes, but this one, whose examples name what it looks for. */
    private static Stream<Class<?>> testsThat(Predicate<Class<?>> wanted) {
        try (Stream<Path> files = Files.walk(TESTS)) {
            return files.filter(file -> file.toString().endsWith("Tests.java"))
                    .<Class<?>>map(TestTagsTests::load)
                    .filter(test -> test != TestTagsTests.class)
                    .filter(wanted)
                    .toList().stream();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** The class of a source file, not initialized: that could start a container. */
    private static Class<?> load(Path file) {
        String name = TESTS.relativize(file).toString().replaceFirst("\\.java$", "").replaceAll("[/\\\\]", ".");
        try {
            return Class.forName(name, false, TestTagsTests.class.getClassLoader());
        } catch (ClassNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String source(Class<?> test) {
        try {
            return Files.readString(TESTS.resolve(test.getName().replace('.', '/') + ".java"));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
