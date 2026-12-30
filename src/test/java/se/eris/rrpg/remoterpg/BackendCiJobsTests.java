package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.yaml.snakeyaml.Yaml;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The CI runs the backend tests in two parts: no test may be in neither, and the check {@code main} requires,
 * {@code backend}, may pass only when both did. The jobs are compared whole, as a setting more (a variable Maven reads,
 * another shell) can have failed tests pass. What keeps this test itself from running it cannot see.
 */
class BackendCiJobsTests {

    @Test
    void everyTestIsInOneOfTheTwoParts_andTheRequiredCheckPassesOnlyWhenBothDid() throws IOException {
        check(workflow());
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
        assertThat(jobs.values()).extracting(job -> job.get("name")).as("the checks' names").doesNotContain("backend");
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
}
