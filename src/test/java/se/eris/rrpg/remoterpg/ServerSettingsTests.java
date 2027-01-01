package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.FileSystemResource;
import se.eris.rrpg.remoterpg.config.FogProperties;
import se.eris.rrpg.remoterpg.service.TrashTimes;
import se.eris.rrpg.remoterpg.store.StoreProperties;
import se.eris.rrpg.remoterpg.ws.PacedUpgradeStrategy;

import java.io.IOException;
import java.util.List;
import java.util.Objects;

import static org.assertj.core.api.Assertions.assertThat;

/** What application.yaml shows as the settings a server may change is what the app goes by without them. */
class ServerSettingsTests {

    @Test
    void theSettingsShownAreTheDefaults() throws IOException {
        assertThat(shown("rrpg.fog.threads")).isEqualTo(FogProperties.DEFAULTS.threads().toString());
        assertThat(shown("rrpg.websocket.read-pace"))
                .isEqualTo(PacedUpgradeStrategy.READ_PACE.replaceAll(".*:|}", ""));
        assertThat(shown("rrpg.campaigns.trash-time")).isEqualTo(TrashTimes.CAMPAIGNS.toDays() + "d");
        assertThat(shown("rrpg.library.trash-time")).isEqualTo(TrashTimes.LIBRARY.toDays() + "d");
        assertThat(shown("rrpg.store.logs-in-memory"))
                .isEqualTo(new StoreProperties(null, null, null, null, null).logsInMemory().toMegabytes() + "MB");
    }

    /** As the app's own file has it: the tests' settings are another. */
    private static String shown(String setting) throws IOException {
        List<PropertySource<?>> documents = new YamlPropertySourceLoader().load("application.yaml",
                new FileSystemResource("src/main/resources/application.yaml"));
        return documents.stream().map(document -> document.getProperty(setting)).filter(Objects::nonNull)
                .map(Object::toString).findFirst().orElse("nothing");
    }
}
