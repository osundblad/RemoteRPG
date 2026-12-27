package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.util.unit.DataSize;

import java.util.Arrays;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static se.eris.rrpg.remoterpg.Refusals.refused;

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

    @Test
    void eachCanBeSetFromItsLeastToItsMostWithTheDefaultBetween() {
        assertThat(limits.all().values()).allSatisfy(limit -> {
            assertThat(limit.min()).as(limit.key()).isPositive().isLessThanOrEqualTo(limit.byDefault());
            assertThat(limit.max()).as(limit.key()).isGreaterThanOrEqualTo(limit.byDefault());
            assertThat(limit.current()).as(limit.key()).isEqualTo(limit.byDefault());
        });
    }

    @Test
    void aChangedOneIsInForceWithinWhatItCanBeSetTo() {
        limits.change(Map.of(Limit.TOKENS_PER_MAP, 100L, Limit.MAPS_PER_CAMPAIGN, 0L,
                Limit.UPLOAD_BYTES, Long.MAX_VALUE));

        assertThat(limits.of(Limit.TOKENS_PER_MAP)).isEqualTo(100);
        assertThat(limits.byKey()).containsEntry("tokensPerMap", 100L);
        assertThat(limits.of(Limit.MAPS_PER_CAMPAIGN)).as("no less than the least").isEqualTo(1);
        assertThat(limits.of(Limit.UPLOAD_BYTES)).as("no more than is configured").isEqualTo(7 * 1024 * 1024);

        limits.change(Map.of());

        assertThat(limits.of(Limit.TOKENS_PER_MAP)).isEqualTo(BoardValidation.MAX_TOKENS_PER_MAP);
    }

    @Test
    void aTextMayStayAsLongAsItWasButGrowNoLonger() {
        limits.change(Map.of(Limit.MAP_NAME_LENGTH, 20L));
        String before = "x".repeat(30);

        assertThatCode(() -> {
            limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", "x".repeat(20), null);
            limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", before, before);
            limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", "x".repeat(25), before);
        }).doesNotThrowAnyException();
        refused(() -> limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", "x".repeat(21), null),
                HttpStatus.BAD_REQUEST, "Map name can be at most 20 characters");
        refused(() -> limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", "x".repeat(31), before),
                HttpStatus.BAD_REQUEST, "at most 20");
        refused(() -> limits.requireLength(Limit.MAP_NAME_LENGTH, "Map name", "x".repeat(21), "short"),
                HttpStatus.BAD_REQUEST, "at most 20");
    }

    @Test
    void whatHoldsMoreThanIsTakenNowIsFullOnlyForMore() {
        limits.change(Map.of(Limit.TOKENS_PER_MAP, 20L));

        assertThat(limits.full(Limit.TOKENS_PER_MAP, 19, 1)).isFalse();
        assertThat(limits.full(Limit.TOKENS_PER_MAP, 20, 1)).isTrue();
        assertThat(limits.full(Limit.TOKENS_PER_MAP, 400, 0)).isFalse();
        assertThat(limits.full(Limit.TOKENS_PER_MAP, 400, -1)).isFalse();
    }
}
