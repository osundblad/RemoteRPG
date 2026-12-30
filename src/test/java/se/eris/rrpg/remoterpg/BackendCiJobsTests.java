package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.yaml.snakeyaml.Yaml;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The CI runs the backend tests in two parts: no test may be in neither, and the check {@code main} requires,
 * {@code backend}, may pass only when both did.
 */
class BackendCiJobsTests {

    @Test
    void everyTestIsInOneOfTheTwoParts() throws IOException {
        Map<String, Object> tests = job("backend-tests");

        assertThat(tests).doesNotContainKeys("if", "continue-on-error");
        List<Map<String, Object>> parts = list(map(map(tests.get("strategy")).get("matrix")).get("include"));
        assertThat(parts).extracting(part -> part.get("tests"))
                .containsExactlyInAnyOrder("-Dgroups=" + TestTags.SPRING, "-DexcludedGroups=" + TestTags.SPRING);
        assertThat(steps(tests)).filteredOn(step -> step.containsKey("run")).singleElement()
                .isEqualTo(Map.of("run", "./mvnw -B test ${{ matrix.tests }}"));
    }

    @Test
    void theRequiredCheckPassesOnlyWhenBothPartsDid() throws IOException {
        Map<String, Object> backend = job("backend");

        assertThat(backend).containsEntry("needs", "backend-tests").containsEntry("if", "always()")
                .doesNotContainKeys("name", "continue-on-error");
        assertThat(steps(backend)).singleElement().isEqualTo(Map.of("run", "test \"$RESULT\" = success",
                "env", Map.of("RESULT", "${{ needs.backend-tests.result }}")));
    }

    private static Map<String, Object> job(String name) throws IOException {
        Map<String, Object> workflow = new Yaml().load(Files.readString(Path.of(".github/workflows/ci.yml")));
        return map(map(workflow.get("jobs")).get(name));
    }

    private static List<Map<String, Object>> steps(Map<String, Object> job) {
        return list(job.get("steps"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Object value) {
        return (List<Map<String, Object>>) value;
    }
}
