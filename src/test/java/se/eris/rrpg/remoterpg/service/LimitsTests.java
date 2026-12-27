package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.util.unit.DataSize;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

/** The limits the pages are told: the code's, but for the sizes of uploads, which the configuration sets. */
class LimitsTests {

    private final Limits limits = new Limits(DataSize.ofMegabytes(3), DataSize.ofMegabytes(7));

    @Test
    void theSizesOfUploadsAreAsConfigured() {
        assertThat(limits.of(Limit.LIBRARY_PICTURE_BYTES)).isEqualTo(3 * 1024 * 1024);
        assertThat(limits.of(Limit.UPLOAD_BYTES)).isEqualTo(7 * 1024 * 1024);
        assertThat(limits.byKey()).containsEntry("libraryPictureBytes", 3L * 1024 * 1024)
                .containsEntry("uploadBytes", 7L * 1024 * 1024);
    }

    @Test
    void theOthersAreTheOnesTheCodeKeeps() {
        assertThat(limits.of(Limit.TOKENS_PER_MAP)).isEqualTo(BoardValidation.MAX_TOKENS_PER_MAP);
        assertThat(limits.byKey()).containsEntry("tokensPerMap", (long) BoardValidation.MAX_TOKENS_PER_MAP)
                .containsEntry("displayNameLength", (long) DisplayNames.MAX_LENGTH);
    }

    @Test
    void everyLimitHasAKeyOfItsOwn() {
        assertThat(limits.byKey().keySet())
                .containsExactlyElementsOf(Arrays.stream(Limit.values()).map(Limit::key).toList());
    }
}
