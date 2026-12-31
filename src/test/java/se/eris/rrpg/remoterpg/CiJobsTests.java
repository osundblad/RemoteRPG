package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.yaml.snakeyaml.Yaml;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The CI runs the backend tests in two parts, and the e2e tests too: no test may be in neither, and the checks
 * {@code main} requires, {@code backend} and {@code e2e}, may pass only when both parts did. The jobs are compared
 * whole, as a setting more (a variable Maven reads, another shell) can have failed tests pass, and so are Playwright's
 * settings, which can leave tests out. What keeps this test itself from running it cannot see.
 */
class CiJobsTests {

    private static final Path WORKFLOW = Path.of(".github/workflows/ci.yml");
    private static final Path PLAYWRIGHT = Path.of("frontend/playwright.config.ts");
    private static final Path PACKAGE = Path.of("frontend/package.json");
    /** A line of a comment, or the start or end of one: {@code //}, {@code /**}, {@code *} or {@code *}{@code /}. */
    private static final Pattern COMMENT = Pattern.compile("\\s*(//|/\\*\\*$|\\*( |/$))");
    /** The checks {@code main} requires, by the names of their jobs. */
    private static final Set<String> REQUIRED = Set.of("backend", "frontend", "image", "e2e");

    @Test
    void everyTestIsInOneOfTheTwoParts_andTheRequiredChecksPassOnlyWhenBothDid() throws IOException {
        check(workflow());
    }

    /** What the board's part leaves out, the other takes, by the same pattern: a new file is in one of them. */
    @Test
    void everyE2eTestIsInOneOfTheTwoProjects_andNoSettingLeavesOneOut() throws IOException {
        checkPlaywright(playwright());
    }

    @Test
    void theE2eScriptRunsPlaywrightAlone() throws IOException {
        checkScripts(Files.readString(PACKAGE));
    }

    /** Another workflow's job could pass under the name of a check {@code main} requires. */
    @Test
    void thisIsTheOnlyWorkflow() throws IOException {
        try (Stream<Path> workflows = Files.list(WORKFLOW.getParent())) {
            assertThat(workflows).containsExactly(WORKFLOW);
        }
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
            `  frontend:\n`                 | `  other:\n    name: Image\n  frontend:\n`
            `  frontend:\n`                 | `  other:\n    name: ${{ 'e2e' }}\n  frontend:\n`
            `chromium\n`                    | `chromium\n      - run: echo PWTEST_X=1 >> "$GITHUB_ENV"\n`
            `run: npx playwright install`   | `run: rm e2e/help.spec.ts; npx playwright install`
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

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '`', textBlock = """
            `forbidOnly: !!process.env['CI'],` | ``
            `fullyParallel: true,`             | `fullyParallel: true, grep: /board/,`
            `testDir: './e2e'`                 | `testDir: './e2e/board'`
            `testIgnore: '**/board.spec.ts'`   | `testIgnore: '**/board*.spec.ts'`
            `expect: {`                        | `retries: 3, expect: {`
            """)
    void aWeakerPlaywrightConfigIsNoticed(String part, String weaker) throws IOException {
        String config = playwright();
        String changed = config.replace(part, weaker == null ? "" : weaker);

        assertThat(changed).isNotEqualTo(config);
        assertThatThrownBy(() -> checkPlaywright(changed)).isInstanceOf(AssertionError.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"e2e\": \"playwright test || true\"", "\"e2e\": \"playwright test --grep board\"",
            "\"pree2e\": \"rm e2e/help.spec.ts\", \"e2e\": \"playwright test\""})
    void aWeakerE2eScriptIsNoticed(String weaker) throws IOException {
        String scripts = Files.readString(PACKAGE);
        String changed = scripts.replace("\"e2e\": \"playwright test\"", weaker);

        assertThat(changed).isNotEqualTo(scripts);
        assertThatThrownBy(() -> checkScripts(changed)).isInstanceOf(AssertionError.class);
    }

    private static String lines(String text) {
        return text.replace("\\n", "\n");
    }

    private static String workflow() throws IOException {
        return Files.readString(WORKFLOW);
    }

    private static String playwright() throws IOException {
        return Files.readString(PLAYWRIGHT);
    }

    /** The whole file but its comments, each on lines of its own. */
    private static void checkPlaywright(String config) {
        assertThat(config.lines().filter(line -> !line.isBlank() && !COMMENT.matcher(line).lookingAt()))
                .containsExactlyElementsOf("""
                        import { defineConfig } from '@playwright/test';
                        export default defineConfig({
                          testDir: './e2e',
                          fullyParallel: true,
                          forbidOnly: !!process.env['CI'],
                          projects: [
                            { name: 'board', testMatch: '**/board.spec.ts' },
                            { name: 'rest', testIgnore: '**/board.spec.ts' },
                          ],
                          reporter: 'list',
                          timeout: 120_000,
                          expect: { timeout: 10_000 },
                          use: {
                            screenshot: 'only-on-failure',
                            baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4200',
                            viewport: { width: 1280, height: 800 },
                            launchOptions: {
                              args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
                            },
                          },
                        });
                        """.lines().toList());
    }

    /** npm runs a script's pre script before it, by its name. */
    private static void checkScripts(String packageJson) {
        // JSON is YAML too
        Map<String, Object> file = new Yaml().load(packageJson);
        assertThat(map(file.get("scripts"))).containsEntry("e2e", "playwright test").doesNotContainKey("pree2e");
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
        assertThat(jobs).allSatisfy((id, job) -> checkName(id, (String) job.get("name")));
    }

    /** A job without a name has its id for one. A name GitHub works out could come to be a required check's. */
    private static void checkName(String id, String name) {
        if (name != null) {
            assertThat(name.strip().toLowerCase(Locale.ROOT)).as("the name of the job " + id).isNotIn(REQUIRED);
            if (!id.equals("e2e-tests")) {
                assertThat(name).as("the name of the job " + id).doesNotContain("${{");
            }
        }
    }

    private static void checkE2e(Map<String, Map<String, Object>> jobs) {
        assertThat(jobs.get("e2e-tests")).isEqualTo(yaml("""
                name: e2e tests (${{ matrix.part }})
                strategy: {fail-fast: false, matrix: {part: [board, rest]}}
                runs-on: ubuntu-latest
                steps:
                  - uses: actions/checkout
                  - uses: actions/setup-java
                    with: {distribution: temurin, java-version: "25", cache: maven}
                  - uses: actions/setup-node
                    with: {node-version: "26", cache: npm, cache-dependency-path: frontend/package-lock.json}
                  - run: npm ci
                    working-directory: frontend
                  - run: npx playwright install --with-deps chromium
                    working-directory: frontend
                  - name: Start the backend and the frontend
                    run: |
                      ./mvnw -B -q spring-boot:test-run > backend.log 2>&1 &
                      (cd frontend && npx ng serve > ../frontend.log 2>&1 &)
                      for i in $(seq 1 120); do
                        curl -sf http://localhost:8080/api/auth/status > /dev/null \
                && curl -sf http://localhost:4200 > /dev/null && exit 0
                        sleep 5
                      done
                      tail -n 50 backend.log frontend.log
                      exit 1
                  - run: npm run e2e -- --project=${{ matrix.part }}
                    working-directory: frontend
                  - if: failure()
                    uses: actions/upload-artifact
                    with:
                      name: e2e-results-${{ matrix.part }}
                      path: |
                        frontend/test-results
                        backend.log
                        frontend.log
                      retention-days: 7
                """));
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
}
