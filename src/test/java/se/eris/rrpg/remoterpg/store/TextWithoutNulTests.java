package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Which text the database could not hold: NUL itself, or its JSON escape in JSON, where it reads as NUL. */
class TextWithoutNulTests {

    @ParameterizedTest
    @ValueSource(strings = {"Al\0ice", "\0", "{\"label\":\"Al\\u0000ice\"}", " [\"a\\\\\\u0000\"]"})
    void textWithNulOrItsEscapeInJsonIsRefused(String text) {
        assertThat(TextWithoutNul.holdsNul(text)).isTrue();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "Alice", "{\"label\":\"Al\\\\u0000ice\"}", "\\u0000", "C:\\u0000", "[\"\\u0001\"]",
            "u0000"})
    void otherTextIsKept(String text) {
        assertThat(TextWithoutNul.holdsNul(text)).isFalse();
    }

    /** The escapes of NUL in JSON, each counted; none in text that is not JSON. */
    @Test
    void eachEscapeInJsonIsCounted() {
        assertThat(TextWithoutNul.escapes("{\"a\":\"\\u0000\",\"b\":\"\0\\u0000\"}")).isEqualTo(2);
        assertThat(TextWithoutNul.escapes("a\\u0000\0")).isZero();
    }

    /**
     * Only what a change brings is refused: a row whose JSON text holds no more escapes of NUL than it held as stored
     * passes, whatever else of the row changed; one with more, or a new one with any, is refused, and a NUL always.
     */
    @Test
    void aChangeIsRefusedOnlyForTheNulsItBrings() {
        UUID id = UUID.randomUUID();
        UUID campaign = UUID.randomUUID();
        String stored = "[\"\\u0000\"]";
        Stored before = Stored.of(new Rows.CampaignSkillRow(id, campaign, stored, false, 1));

        assertThatCode(() -> TextWithoutNul.check(
                Stored.of(new Rows.CampaignSkillRow(id, campaign, stored, true, 2)), before))
                .doesNotThrowAnyException();
        assertThatCode(() -> TextWithoutNul.check(
                Stored.of(new Rows.CampaignSkillRow(id, campaign, "[\"a\",\"\\u0000\"]", false, 1)), before))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> TextWithoutNul.check(
                Stored.of(new Rows.CampaignSkillRow(id, campaign, "[\"\\u0000\",\"\\u0000\"]", false, 1)), before))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("NUL");
        assertThatThrownBy(() -> TextWithoutNul.check(
                Stored.of(new Rows.CampaignSkillRow(id, campaign, stored, false, 1)), null))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> TextWithoutNul.check(
                Stored.of(new Rows.CampaignSkillRow(id, campaign, "Sword\0", false, 1)), before))
                .isInstanceOf(ResponseStatusException.class);
    }
}
