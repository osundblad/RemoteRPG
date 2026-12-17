package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Which text the database could not hold: NUL, which a text column refuses; its JSON escape is text as any other. */
class TextWithoutNulTests {

    @ParameterizedTest
    @ValueSource(strings = {"Al\0ice", "\0", "{\"label\":\"Al\0ice\"}"})
    void textWithNulIsRefused(String text) {
        assertThat(TextWithoutNul.holdsNul(text)).isTrue();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "Alice", "{\"label\":\"Al\\u0000ice\"}", "\\u0000", "[\\u0000]", "u0000"})
    void otherTextIsKept(String text) {
        assertThat(TextWithoutNul.holdsNul(text)).isFalse();
    }

    /** A row, or a row of its children, with a NUL in a text is refused; the escape of one is kept. */
    @Test
    void aRowOrAChildRowWithANulIsRefused() {
        UUID id = UUID.randomUUID();
        UUID campaign = UUID.randomUUID();
        Rows.CampaignSkillRow escaped = new Rows.CampaignSkillRow(id, campaign, "[\"\\u0000\"]", false, 1);
        Rows.CampaignSkillRow nul = new Rows.CampaignSkillRow(id, campaign, "Sword\0", false, 1);

        assertThatCode(() -> TextWithoutNul.check(Stored.of(escaped))).doesNotThrowAnyException();
        assertThatThrownBy(() -> TextWithoutNul.check(Stored.of(nul)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("NUL");
        assertThatThrownBy(() -> TextWithoutNul.check(new Stored(escaped, List.of(List.of(escaped, nul)))))
                .isInstanceOf(ResponseStatusException.class);
    }
}
