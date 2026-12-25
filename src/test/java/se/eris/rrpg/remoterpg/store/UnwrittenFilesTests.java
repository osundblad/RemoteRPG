package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

/** What could not be written when the server stopped is not forgotten in its folder, nor kept there for good. */
@ExtendWith(OutputCaptureExtension.class)
class UnwrittenFilesTests {

    private static final Instant NOW = Instant.parse("2026-12-25T12:00:00Z");

    @TempDir
    Path dir;

    private UnwrittenFiles files(Path in) {
        return new UnwrittenFiles(in, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private Path file(String name, Duration age) throws IOException {
        Path file = Files.writeString(dir.resolve(name), "[]");
        Files.setLastModifiedTime(file, FileTime.from(NOW.minus(age)));
        return file;
    }

    @Test
    void theLogRemindsOfThoseThatWait_andOldOnesAreDeleted_andNothingElseIsTouched(CapturedOutput output)
            throws IOException {
        Path recent = file(UnwrittenFiles.in(dir, NOW).getFileName().toString(), Duration.ofDays(59));
        Path old = file("rrpg-unwritten-1.json", UnwrittenFiles.KEPT);
        Path other = file("notes.json", Duration.ofDays(400));
        Path folder = Files.createDirectory(dir.resolve("rrpg-unwritten-2.json"));

        files(dir).look();

        assertThat(recent).exists();
        assertThat(old).doesNotExist();
        assertThat(other).exists();
        assertThat(folder).exists();
        assertThat(output).contains("could not be written when the server stopped").contains(recent.getFileName()
                .toString()).doesNotContain("notes.json");
    }

    @Test
    void nothingIsSaidWithoutAny(CapturedOutput output) {
        files(dir).look();
        files(dir.resolve("missing")).look();

        assertThat(output).doesNotContain("not written").doesNotContain("could not be written");
    }
}
