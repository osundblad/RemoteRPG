package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.EnumerablePropertySource;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The tests' settings file ({@code config/application.yaml} of the test sources) is read by the development server
 * too, as {@code ./mvnw spring-boot:test-run} runs on the test classpath: a test's small limit or made-up superadmin
 * put there would reach the dev run (a 20 KB limit on library images once did). So it holds only the store's flush
 * delay, which the dev profile sets for itself; the settings of some tests only are their annotation's properties
 * (see {@link ApplicationTest}).
 */
class TestSettingsTests {

    @Test
    void theTestsSettingsFileHoldsOnlyTheFlushDelay() throws IOException {
        assertThat(settings("config/application.yaml")).containsOnlyKeys("rrpg.store.flush-delay")
                .containsEntry("rrpg.store.flush-delay", "0s");
    }

    @Test
    void theDevProfileSetsItsOwnFlushDelay() throws IOException {
        assertThat(settings("application-dev.yaml")).containsEntry("rrpg.store.flush-delay", "30s");
    }

    /** The settings of a YAML file on the classpath, by their full names. */
    private static Map<String, String> settings(String path) throws IOException {
        List<PropertySource<?>> documents = new YamlPropertySourceLoader().load(path, new ClassPathResource(path));
        return documents.stream()
                .map(document -> (EnumerablePropertySource<?>) document)
                .flatMap(document -> Arrays.stream(document.getPropertyNames())
                        .map(name -> Map.entry(name, String.valueOf(document.getProperty(name)))))
                .collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    }
}
