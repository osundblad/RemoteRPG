package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.FileSystemResource;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.assertj.core.api.Assertions.assertThat;

class ContentEtagsTests {

    @TempDir
    Path folder;

    private final ContentEtags etags = new ContentEtags();

    private FileSystemResource file(String name, String content) throws IOException {
        return new FileSystemResource(Files.writeString(folder.resolve(name), content));
    }

    @Test
    void theTagIsAHashOfWhatTheFileHolds_inQuotes() throws IOException {
        String tag = etags.of(file("hero.jpg", "a picture"));

        assertThat(tag).matches("\"[0-9a-f]{32}\"");
        assertThat(etags.of(file("copy.jpg", "a picture"))).isEqualTo(tag);
        assertThat(etags.of(file("other.jpg", "another picture"))).isNotEqualTo(tag);
    }

    @Test
    void aFileIsHashedOnce() throws IOException {
        FileSystemResource hero = file("hero.jpg", "a picture");

        String first = etags.of(hero);
        String second = etags.of(hero);

        assertThat(second).isSameAs(first);
        assertThat(etags.kept()).isEqualTo(1);
    }

    @Test
    void aFileThatChangedIsHashedAgain() throws IOException {
        String before = etags.of(file("hero.jpg", "a picture"));

        String after = etags.of(file("hero.jpg", "a picture, changed"));

        assertThat(after).isNotEqualTo(before);
    }

    @Test
    void aFileThatCannotBeReadGetsNoTag() {
        assertThat(etags.of(new FileSystemResource(folder.resolve("no-such-file.jpg")))).isNull();
        // What has no address is no file of the app
        assertThat(etags.of(new ByteArrayResource(new byte[]{1, 2, 3}))).isNull();
        assertThat(etags.kept()).isZero();
    }

    @Test
    void theTagsKeptAreBounded() throws IOException {
        for (int i = 0; i <= ContentEtags.MOST; i++) {
            etags.of(file("picture-" + i + ".svg", "picture " + i));
        }

        assertThat(etags.kept()).isBetween(1, ContentEtags.MOST);
        // Forgotten tags are worked out again, the same
        assertThat(etags.of(file("picture-0.svg", "picture 0"))).isEqualTo(etags.of(file("copy.svg", "picture 0")));
    }
}
