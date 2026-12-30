package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.DisabledIf;
import org.junit.jupiter.api.condition.DisabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.platform.commons.annotation.Testable;
import org.junit.platform.commons.support.AnnotationSupport;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.annotation.MergedAnnotation;
import org.springframework.core.annotation.MergedAnnotations;
import org.springframework.core.annotation.MergedAnnotations.SearchStrategy;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Objects;
import java.util.Set;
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
        assertThat(classes().filter(TestTagsTests::startsTheApp)).hasSizeGreaterThan(200)
                .allSatisfy(test -> assertThat(tags(test)).as(test.getName()).contains(TestTags.SPRING));
    }

    @Test
    void whatNeedsDockerIsTaggedDocker() {
        assertThat(classes().filter(test -> hasTheAppsDatabase(test)
                || test.getEnclosingClass() == null && hasTests(test) && usesDocker(source(test))))
                .hasSizeGreaterThan(200)
                .allSatisfy(test -> assertThat(tags(test)).as(test.getName()).contains(TestTags.DOCKER));
    }

    @Test
    void aLocalOnlyTestIsTaggedSo_andLeftOutInTheCi() {
        assertThat(tags(LocalOnly.class)).containsExactly(TestTags.LOCAL_ONLY);
        assertThat(LocalOnly.class.getAnnotation(DisabledIfEnvironmentVariable.class))
                .satisfies(left -> assertThat(left.named()).isEqualTo("CI"))
                .satisfies(left -> assertThat("true").matches(left.matches()));
    }

    /**
     * A test left out somewhere can break without anybody noticing, so each is named here: one more is a decision of
     * its own, above all for a test of who may do what.
     */
    @Test
    void onlyTheseTestsAreLeftOutSomewhere() {
        assertThat(classes().flatMap(test -> Stream.concat(Stream.of(test), Arrays.stream(test.getDeclaredMethods())))
                .filter(TestTagsTests::isLeftOutSomewhere)
                .map(TestTagsTests::name))
                .containsExactlyInAnyOrder("LocalOnly", "TutorialServer",
                        "ExportDownloadsTests$OnTheDisk.onLinux_aProcessIsNamedByTheTicksFromTheBootToItsStart",
                        "ExportDownloadsTests$OnTheDisk.elsewhere_aProcessIsNamedByItsStartToTheMillisecond");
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

    /** Whether JUnit's {@code @Disabled} or one of its conditions is on it, itself or through another annotation. */
    private static boolean isLeftOutSomewhere(AnnotatedElement test) {
        return MergedAnnotations.from(test).stream().<Class<?>>map(MergedAnnotation::getType)
                .anyMatch(type -> type.equals(Disabled.class)
                        || type.getPackage().equals(DisabledIf.class.getPackage()));
    }

    /** The class's name, within the one it is in, or the method's with it, without packages. */
    private static String name(AnnotatedElement test) {
        return test instanceof Method method ? name(method.getDeclaringClass()) + "." + method.getName()
                : ((Class<?>) test).getName().replaceFirst("^.*\\.", "");
    }

    /**
     * Those of the class, its own and those its annotations bring, and those of the classes it is in, as JUnit reads
     * them.
     */
    private static Set<String> tags(Class<?> test) {
        return Stream.<Class<?>>iterate(test, Objects::nonNull, Class::getEnclosingClass)
                .flatMap(in -> AnnotationSupport.findRepeatableAnnotations(in, Tag.class).stream())
                .map(Tag::value)
                .collect(Collectors.toSet());
    }

    /** Whether the class, or one in it, has a test. */
    private static boolean hasTests(Class<?> type) {
        return withThoseIn(type).flatMap(in -> Arrays.stream(in.getDeclaredMethods()))
                .anyMatch(method -> AnnotationSupport.isAnnotated(method, Testable.class));
    }

    private static Stream<Class<?>> withThoseIn(Class<?> type) {
        return Stream.concat(Stream.of(type), Arrays.stream(type.getDeclaredClasses())
                .flatMap(TestTagsTests::withThoseIn));
    }

    /**
     * All classes of the test sources, those within others too, but this one, whose examples name what it looks for.
     */
    private static Stream<Class<?>> classes() {
        try (Stream<Path> files = Files.walk(TESTS)) {
            return files.filter(file -> file.toString().endsWith(".java"))
                    .<Class<?>>map(TestTagsTests::load)
                    .filter(test -> test != TestTagsTests.class)
                    .flatMap(TestTagsTests::withThoseIn)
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
