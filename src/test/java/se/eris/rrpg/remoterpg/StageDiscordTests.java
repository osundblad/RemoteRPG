package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Stage has a copy of production's campaigns, with the Discord channels they post to: its env file turns the posting
 * off, which Compose has to hand on to the app. Elsewhere it stays on.
 */
class StageDiscordTests {

    @Test
    void theEnvFileMayTurnDiscordOff_andTheReadmesStageDoes() throws IOException {
        assertThat(Files.readString(Path.of("docker-compose.yaml")))
                .contains("RRPG_DISCORD_ENABLED: ${RRPG_DISCORD_ENABLED:-true}");
        assertThat(Files.readString(Path.of("src/main/resources/application.yaml")))
                .contains("enabled: ${RRPG_DISCORD_ENABLED:true}");
        assertThat(Files.readString(Path.of("docs/stage.md"))).contains("\nRRPG_DISCORD_ENABLED=false\n");
    }
}
