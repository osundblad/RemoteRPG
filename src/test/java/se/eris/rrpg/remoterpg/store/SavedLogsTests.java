package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import se.eris.rrpg.remoterpg.store.Unwritten.OfCampaign;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The logs that wait when the server stops get into the file with the play state, and the app's log says so. */
@ExtendWith(OutputCaptureExtension.class)
class SavedLogsTests {

    @TempDir
    Path dir;

    private final Unwritten unwritten = new Unwritten("134",
            List.of(campaign("large".repeat(1_000)), campaign("small")));
    private Path file;

    private static OfCampaign campaign(String line) {
        return new OfCampaign(UUID.randomUUID(), UUID.randomUUID(), List.of(), UUID.randomUUID(), List.of(),
                List.of(LaterWrite.of("x", line)));
    }

    @BeforeEach
    void thePlayStateIsSaved() throws IOException {
        file = UnwrittenFiles.in(dir, Instant.now());
        UnwrittenFiles.save(file, unwritten.withoutLogs()::writeTo);
    }

    @Test
    void thatTheyAreSavedIsSaid(CapturedOutput log) throws IOException {
        DelayedWrites.saveLogsToo(unwritten, file, 1_000_000);

        assertThat(Files.readString(file)).contains("large").contains("small");
        assertThat(log).contains("The dice and fight logs are saved in " + file + " too").doesNotContain("but for");
    }

    @Test
    void thoseWithoutRoomAreLeftOut_whichIsSaid(CapturedOutput log) throws IOException {
        DelayedWrites.saveLogsToo(unwritten, file, 1_000);

        assertThat(Files.readString(file)).doesNotContain("large").contains("small");
        assertThat(log).contains("but for those of 1 campaigns, which are too large");
    }

    @Test
    void withRoomForNoneTheFileStaysAsItWas(CapturedOutput log) throws IOException {
        String before = Files.readString(file);

        DelayedWrites.saveLogsToo(unwritten, file, 10);

        assertThat(file).hasContent(before);
        assertThat(log).contains("None of the dice and fight logs").doesNotContain("are saved in");
    }
}
