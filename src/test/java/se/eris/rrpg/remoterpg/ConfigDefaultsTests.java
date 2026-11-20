package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.MutablePropertySources;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.PropertySourcesPropertyResolver;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** What application.yaml leaves to the environment. */
class ConfigDefaultsTests {

    /**
     * There is no default database: a run without DB_URL must not reach localhost:5432, where the production database
     * of a hosting computer may be listening, and run its migrations there.
     */
    @Test
    void theDatabaseHasNoDefault() throws IOException {
        List<PropertySource<?>> yaml = new YamlPropertySourceLoader()
                .load("application", new ClassPathResource("application.yaml"));
        MutablePropertySources sources = new MutablePropertySources();
        yaml.forEach(sources::addLast);
        PropertySourcesPropertyResolver resolver = new PropertySourcesPropertyResolver(sources);
        resolver.setIgnoreUnresolvableNestedPlaceholders(true);

        assertThat(resolver.getProperty("spring.datasource.url")).isEmpty();
        assertThat(resolver.getProperty("spring.datasource.username")).isEmpty();
        assertThat(resolver.getProperty("spring.datasource.password")).isEmpty();
    }
}
