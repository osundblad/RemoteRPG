package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.util.unit.DataSize;

import java.util.Arrays;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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

        assertThat(limits.noRoom(Limit.TOKENS_PER_MAP, 19, 1)).isNull();
        assertThat(limits.noRoom(Limit.TOKENS_PER_MAP, 400, 0)).isNull();
        assertThat(limits.noRoom(Limit.TOKENS_PER_MAP, 400, -1)).isNull();
        assertThat(limits.noRoom(Limit.TOKENS_PER_MAP, 20, 1))
                .isEqualTo("This map has 20 tokens, the most it can have");
        assertThat(limits.noRoom(Limit.TOKENS_PER_MAP, 18, 3))
                .isEqualTo("This map has 18 tokens and can have at most 20, so 3 more are too many");
        assertThat(limits.noRoom(Limit.TOKENS_PER_MAP, 400, 1))
                .isEqualTo("This map has 400 tokens and can have at most 20 now; those it has stay");
        refused(() -> limits.requireRoom(Limit.TOKENS_PER_MAP, 20, 1), HttpStatus.BAD_REQUEST, "the most it can have");
    }

    @Test
    void aRefusalSaysWhoseThingsTheyAre() {
        limits.change(Map.of(Limit.MAPS_PER_CAMPAIGN, 1L, Limit.TOKENS_PER_PLAYER, 2L));

        assertThat(limits.noRoom(Limit.MAPS_PER_CAMPAIGN, 1, 1))
                .isEqualTo("This campaign has 1 map, the most it can have");
        assertThat(limits.noRoom(Limit.TOKENS_PER_PLAYER, 5, 1))
                .isEqualTo("You have 5 tokens on this map and can have at most 2 now; those you have stay");
        assertThatThrownBy(() -> limits.noRoom(Limit.MAP_NAME_LENGTH, 1, 1))
                .isInstanceOf(IllegalStateException.class);
    }
}
