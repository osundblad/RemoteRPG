package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.multipart.MultipartFile;
import se.eris.rrpg.remoterpg.service.GeneratorService.FileKind;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;

/**
 * A table project's upload as the request brings it: its files' sizes (to refuse it before anything is read), what
 * they hold, by name, and what the uploader chose for the files an earlier upload left undecided.
 */
class GeneratorUploadFilesTests {

    /** An uploaded file of the name; null for one sent without a name. */
    private static MultipartFile file(String name, String content) {
        return new MockMultipartFile("files", name, "application/json", content.getBytes(StandardCharsets.UTF_8)) {
            @Override
            public String getOriginalFilename() {
                return name;
            }
        };
    }

    @Test
    void theFilesAreReadByName_aFileWithoutOneAsTableJson() throws Exception {
        List<MultipartFile> files = List.of(file("loot.json", "{}"), file(null, "[1, 2]"), file("loot.json", "{ }"));

        assertThat(GeneratorUploads.sizesOf(files)).containsExactly(entry("loot.json", 3L), entry("table.json", 6L));
        assertThat(GeneratorUploads.contentsOf(files)).containsOnlyKeys("loot.json", "table.json")
                .hasEntrySatisfying("loot.json", bytes -> assertThat(new String(bytes, StandardCharsets.UTF_8))
                        .isEqualTo("{ }"));
    }

    @Test
    void theKindsAreAsTheUploaderChose_theLastListOfAName() {
        Map<String, FileKind> kinds = GeneratorUploads.kindsOf(List.of("a.json", "both.json"), null,
                List.of("both.json", "c.json"));

        assertThat(kinds).containsOnly(entry("a.json", FileKind.TABLE), entry("both.json", FileKind.SKIP),
                entry("c.json", FileKind.SKIP));
        assertThat(GeneratorUploads.kindsOf(null, List.of("f.json"), null)).containsOnly(entry("f.json",
                FileKind.FORM));
    }
}
