package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** A form kept under a bad name from before names were checked is still downloaded inside its folder. */
class GeneratorEntryNameTests {

    @Test
    void aNameBecomesOneFileNameWithoutFoldersOrALeadingDot() {
        // one file name, without a folder in it, so it unzips into forms/
        assertThat(GeneratorService.entryName("../../evil.txt")).isEqualTo("_.._evil.txt");
        assertThat(GeneratorService.entryName("..\\..\\evil.txt")).doesNotContain("\\").doesNotStartWith(".");
        assertThat(GeneratorService.entryName(".bashrc")).isEqualTo("bashrc");
        assertThat(GeneratorService.entryName("...")).isEqualTo("form.txt");
        assertThat(GeneratorService.entryName("orc.yaml")).isEqualTo("orc.yaml");
    }
}
