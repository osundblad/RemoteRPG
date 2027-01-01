package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.MockedStatic;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.yaml.snakeyaml.Yaml;

import java.io.IOException;
import java.nio.file.AccessDeniedException;
import java.nio.file.DirectoryIteratorException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.CALLS_REAL_METHODS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.when;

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
    void onlyNamesOfItsOwnAreLookedAt_andWhatWasCutOffIsKeptAsLong(CapturedOutput output) throws IOException {
        Path strange = file("rrpg-unwritten-1\nERROR all is lost.json", Duration.ofDays(400));
        Path oldPart = file("rrpg-unwritten-2.json.part", UnwrittenFiles.KEPT);
        Path part = file("rrpg-unwritten-3.json.part", Duration.ofDays(1));

        files(dir).look();

        assertThat(strange).exists();
        assertThat(oldPart).doesNotExist();
        assertThat(part).exists();
        assertThat(output).contains("rrpg-unwritten-3.json.part]").doesNotContain("all is lost");
    }

    @Test
    void oneThatCannotBeDeletedDoesNotKeepTheOthers(CapturedOutput output) throws IOException {
        List<Path> old = List.of(file("rrpg-unwritten-1.json", UnwrittenFiles.KEPT),
                file("rrpg-unwritten-2.json", UnwrittenFiles.KEPT));
        // The first it tries to delete, as a folder's files come in any order
        AtomicReference<Path> stuck = new AtomicReference<>();

        try (var _ = mockStatic(Files.class, call -> {
            if (call.getMethod().getName().equals("deleteIfExists")
                    && stuck.compareAndSet(null, call.getArgument(0))) {
                throw new AccessDeniedException("no");
            }
            return call.callRealMethod();
        })) {
            files(dir).look();
        }

        assertThat(old).filteredOn(Files::exists).containsExactly(stuck.get());
        assertThat(output).contains("Could not delete " + stuck.get())
                .contains("[" + stuck.get().getFileName() + "]");
    }

    @Test
    void theLogSaysInTimeThatNothingCouldBeSavedInTheFolder(CapturedOutput output) throws IOException {
        Files.setPosixFilePermissions(dir, PosixFilePermissions.fromString("r-x------"));
        try {
            files(dir).look();
        } finally {
            Files.setPosixFilePermissions(dir, PosixFilePermissions.fromString("rwx------"));
        }

        assertThat(output).contains(dir + " cannot be written in");
    }

    @Test
    void aFileIsWholeAndItsOwnersOnly_orThereIsNone() throws IOException {
        Path saved = UnwrittenFiles.in(dir.resolve("new"), NOW);
        UnwrittenFiles.save(saved, UnwrittenText.of("[1]"));

        assertThat(saved).hasContent("[1]");
        assertThat(Files.getPosixFilePermissions(saved)).isEqualTo(PosixFilePermissions.fromString("rw-------"));

        Path full = UnwrittenFiles.in(dir.resolve("full"), NOW);
        UnwrittenFiles.Content noRoom = out -> {
            out.write('[');
            throw new IOException("No space left on device");
        };
        assertThatThrownBy(() -> UnwrittenFiles.save(full, noRoom)).hasMessage("No space left on device");
        assertThat(full.getParent()).isEmptyDirectory();

        assertThatThrownBy(() -> UnwrittenFiles.putInPlaceOf(saved, noRoom)).hasMessage("No space left on device");
        assertThat(saved).hasContent("[1]");
        try (var files = Files.list(saved.getParent())) {
            assertThat(files).containsExactly(saved);
        }
    }

    /**
     * The file is saved last of all: after the requests under way, and after the tries to write to a database that is
     * away. Docker must not kill the app before that.
     */
    @Test
    void dockerWaitsUntilTheFileIsSaved() throws IOException {
        Map<?, ?> compose = new Yaml().load(Files.readString(Path.of("docker-compose.yaml")));
        String waits = (String) ((Map<?, ?>) ((Map<?, ?>) compose.get("services")).get("app")).get("stop_grace_period");
        Matcher phase = Pattern.compile("timeout-per-shutdown-phase: (\\d+)s")
                .matcher(Files.readString(Path.of("src/main/resources/application.yaml")));

        assertThat(phase.find()).isTrue();
        assertThat(waits).endsWith("s");
        assertThat(Long.parseLong(waits.replace("s", "")) * 1_000)
                .isGreaterThanOrEqualTo(Long.parseLong(phase.group(1)) * 1_000 + DelayedWrites.STOP_TRIES_MS + 20_000);
    }

    @Test
    void nothingIsSaidWithoutAny(CapturedOutput output) {
        files(dir).look();
        files(dir.resolve("missing")).look();

        assertThat(output).doesNotContain("not written").doesNotContain("could not be written")
                .doesNotContain("cannot be written");
    }

    /** The latest might be the one that is missing. */
    @Test
    void noneIsPutBackWhenTheyCannotAllBeLookedFor(CapturedOutput output) throws IOException {
        Path one = file("rrpg-unwritten-9.json", Duration.ZERO);
        DirectoryStream<Path> breaks = mock();
        Iterator<Path> found = mock();
        when(breaks.iterator()).thenReturn(found);
        when(found.hasNext()).thenReturn(true).thenThrow(new DirectoryIteratorException(new IOException("broken")));
        when(found.next()).thenReturn(one);
        try (MockedStatic<Files> files = mockStatic(Files.class, CALLS_REAL_METHODS)) {
            files.when(() -> Files.newDirectoryStream(any(Path.class), anyString())).thenReturn(breaks);

            assertThat(files(dir).waiting()).isEmpty();
        }
        assertThat(output).contains("Could not look for changes to put back in " + dir);
    }

    @Test
    void thoseToPutBackAreTheFinishedOnes_theLatestFirst() throws IOException {
        Path third = file("rrpg-unwritten-100.json", Duration.ZERO);
        Path first = file("rrpg-unwritten-9.json", Duration.ZERO);
        Path second = file("rrpg-unwritten-10.json", Duration.ZERO);
        file("rrpg-unwritten-11.json.part", Duration.ZERO);
        file("rrpg-unwritten-12.json.left", Duration.ZERO);
        file("rrpg-unwritten-x.json", Duration.ZERO);
        Files.createSymbolicLink(dir.resolve("rrpg-unwritten-13.json"), first);

        assertThat(files(dir).waiting()).containsExactly(third, second, first);
        assertThat(files(dir.resolve("none")).waiting()).isEmpty();
    }

    @Test
    void whatIsLeftOfAFileTakesItsPlace_andIsAsOldAsItWas() throws IOException {
        Path file = file("rrpg-unwritten-1.json", Duration.ofDays(59));
        Files.writeString(dir.resolve("rrpg-unwritten-1.json.left"), "from a start that was killed");
        Files.writeString(dir.resolve("rrpg-unwritten-1.json.left.part"), "from another");

        files(dir).replace(file, UnwrittenText.of("the rest"));

        assertThat(file).hasContent("the rest");
        assertThat(Files.getLastModifiedTime(file).toInstant()).isEqualTo(NOW.minus(Duration.ofDays(59)));
        try (var files = Files.list(dir)) {
            assertThat(files).containsExactly(file);
        }
    }
}
