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
 * What the app could not write to the database when it stopped is saved in a volume, which outlives its container: a
 * deployment makes a new one. The image has the folder, owned by the user the app runs as, whose owner a new volume
 * takes over.
 */
class UnwrittenVolumeTests {

    @Test
    void theAppSavesWhatIsUnwrittenInAVolumeOfItsOwn_whichItMayWriteIn() throws IOException {
        Map<String, Object> compose = map(new Yaml().load(Files.readString(Path.of("docker-compose.yaml"))));
        Map<String, Object> app = map(map(compose.get("services")).get("app"));
        String dir = (String) map(app.get("environment")).get("RRPG_STORE_UNWRITTENDIR");

        assertThat(dir).startsWith("/");
        assertThat(app.get("volumes")).isEqualTo(List.of("app-data:" + dir));
        assertThat(map(compose.get("volumes"))).containsKey("app-data");
        assertThat(Files.readString(Path.of("Dockerfile"))).contains("install -d -o rrpg -g rrpg -m 700 " + dir + "\n")
                .contains("USER rrpg")
                // The files in the volume belong to the number, whatever a newer base image has of users
                .contains("groupadd --system --gid 999 rrpg && useradd --system --uid 999 --gid 999 ");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object value) {
        return (Map<String, Object>) value;
    }
}
