package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.yaml.snakeyaml.Yaml;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The CI runs the backend tests in two parts, and the e2e tests too: no test may be in neither, and the checks
 * {@code main} requires, {@code backend} and {@code e2e}, may pass only when both parts did. The jobs are compared
 * whole, as a setting more (a variable Maven reads, another shell) can have failed tests pass; of the e2e tests' job,
 * all but the steps that make ready for them. What keeps this test itself from running it cannot see.
 */
class CiJobsTests {

    @Test
    void everyTestIsInOneOfTheTwoParts_andTheRequiredChecksPassOnlyWhenBothDid() throws IOException {
        check(workflow());
    }

    /** What the board's part leaves out, the other takes, by the same pattern: a new file is in one of them. */
    @Test
    void everyE2eTestIsInOneOfTheTwoProjects() throws IOException {
        assertThat(Files.readString(Path.of("frontend/playwright.config.ts"))).contains("""
                  projects: [
                    { name: 'board', testMatch: '**/board.spec.ts' },
                    { name: 'rest', testIgnore: '**/board.spec.ts' },
                  ],
                """);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '`', textBlock = """
            jobs:                           | `env: {MAVEN_ARGS: -Dmaven.test.failure.ignore=true}\njobs:`
            jobs:                           | `defaults: {run: {shell: 'bash -c "bash {0} || true"'}}\njobs:`
            `  pull_request:`               | `  pull_request: {paths: [docs/**]}`
            `    name: backend tests (app)` | `    name: backend tests (app)\n    continue-on-error: true`
            `    name: backend tests (app)` | `    name: backend tests (app)\n    env: {MAVEN_ARGS: -DskipTests}`
            `    name: backend tests (app)` | `    name: backend tests (app)\n    if: false`
            -DexcludedGroups=spring         | -DexcludedGroups=docker
            `=spring -DfailIfNoTests=true`  | =spring
            `    if: always()\n`            | ``
            ` && test "$REST" = success`    | ``
            `  frontend:\n`                 | `  other:\n    name: backend\n  frontend:\n`
            `  frontend:\n`                 | `  other:\n    name: e2e\n  frontend:\n`
            `        part: [board, rest]`   | `        part: [rest]`
            `    name: e2e tests (`         | `    continue-on-error: true\n    name: e2e tests (`
            ` --project=${{ matrix.part }}` | ` --project=rest`
            ` --project=${{ matrix.part }}` | ` --project=${{ matrix.part }} || true`
            ` --project=${{ matrix.part }}` | ` --project=${{ matrix.part }} --pass-with-no-tests`
            ` test "$TESTS" = success`      | ` test "$TESTS" != failure`
            `    needs: e2e-tests\n    if: always()\n` | `    needs: e2e-tests\n`
            """)
    void aWeakerWorkflowIsNoticed(String part, String weaker) throws IOException {
        String workflow = workflow();
        String changed = workflow.replace(lines(part), lines(weaker));

        assertThat(changed).isNotEqualTo(workflow);
        assertThatThrownBy(() -> check(changed)).isInstanceOf(AssertionError.class);
    }

    private static String lines(String text) {
        return text.replace("\\n", "\n");
    }

    private static String workflow() throws IOException {
        return Files.readString(Path.of(".github/workflows/ci.yml"));
    }

    private static void check(String text) {
        // Which release of an action it is, its commit, is Dependabot's to change
        Map<Object, Object> workflow = new Yaml().load(text.replaceAll("(uses: [\\w/-]+)@[0-9a-f]{40}\\b", "$1"));
        // YAML reads the key on as true
        assertThat(workflow).containsOnlyKeys("name", true, "permissions", "jobs");
        assertThat(workflow.get(true)).isEqualTo(yaml("{push: {branches: [main]}, pull_request: }"));

        Map<String, Map<String, Object>> jobs = map(workflow.get("jobs"));
        assertThat(jobs.get("backend-app")).isEqualTo(part("app", "-Dgroups=" + TestTags.SPRING));
        assertThat(jobs.get("backend-rest")).isEqualTo(part("rest", "-DexcludedGroups=" + TestTags.SPRING));
        assertThat(jobs.get("backend")).isEqualTo(yaml("""
                needs: [backend-app, backend-rest]
                if: always()
                runs-on: ubuntu-latest
                steps:
                  - run: test "$APP" = success && test "$REST" = success
                    env:
                      APP: ${{ needs.backend-app.result }}
                      REST: ${{ needs.backend-rest.result }}
                """));
        checkE2e(jobs);
        assertThat(jobs.values()).extracting(job -> job.get("name")).as("the checks' names")
                .doesNotContain("backend", "e2e");
    }

    private static void checkE2e(Map<String, Map<String, Object>> jobs) {
        Map<String, Object> parts = new HashMap<>(jobs.get("e2e-tests"));
        List<Map<String, Object>> steps = list(parts.remove("steps"));
        assertThat(parts).isEqualTo(yaml("""
                name: e2e tests (${{ matrix.part }})
                strategy: {fail-fast: false, matrix: {part: [board, rest]}}
                runs-on: ubuntu-latest
                """));
        assertThat(steps).contains(map(yaml("""
                run: npm run e2e -- --project=${{ matrix.part }}
                working-directory: frontend
                """)));
        assertThat(jobs.get("e2e")).isEqualTo(yaml("""
                needs: e2e-tests
                if: always()
                runs-on: ubuntu-latest
                steps:
                  - run: test "$TESTS" = success
                    env: {TESTS: "${{ needs.e2e-tests.result }}"}
                """));
    }

    private static Object part(String name, String tests) {
        return yaml("""
                name: backend tests (%s)
                runs-on: ubuntu-latest
                steps:
                  - uses: actions/checkout
                  - uses: actions/setup-java
                    with: {distribution: temurin, java-version: "25", cache: maven}
                  - run: ./mvnw -B test %s -DfailIfNoTests=true
                """.formatted(name, tests));
    }

    private static Object yaml(String text) {
        return new Yaml().load(text);
    }

    @SuppressWarnings("unchecked")
    private static <T> Map<String, T> map(Object value) {
        return (Map<String, T>) value;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Object value) {
        return (List<Map<String, Object>>) value;
    }
}
