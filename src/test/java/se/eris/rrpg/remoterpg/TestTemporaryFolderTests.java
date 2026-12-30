package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TestTemporaryFolderTests {

    @TempDir
    Path folder;

    /**
     * What keeps the download tests from counting another server's archives, another test JVM's too (see the surefire
     * plugin).
     */
    @Test
    void eachTestJvmHasATemporaryFolderOfItsOwnInTheBuilds() {
        Path temporary = Path.of(System.getProperty("java.io.tmpdir"));

        assertThat(temporary).isDirectory();
        assertThat(temporary.getParent()).endsWith(Path.of("target", "test-tmp"));
        assertThat(temporary.getFileName().toString()).matches("[1-9][0-9]*");
    }

    @Test
    void aMissingFolder_isMade() {
        Path missing = folder.resolve("target").resolve("test-tmp");

        TestTemporaryFolder.make(missing);

        assertThat(missing).isDirectory();
    }

    @Test
    void oneThatCannotBeMade_stopsTheRun() throws IOException {
        Path file = Files.writeString(folder.resolve("taken"), "not a folder");

        assertThatThrownBy(() -> TestTemporaryFolder.make(file.resolve("test-tmp")))
                .isInstanceOf(UncheckedIOException.class)
                .hasMessageContaining("cannot be made");
    }
}
