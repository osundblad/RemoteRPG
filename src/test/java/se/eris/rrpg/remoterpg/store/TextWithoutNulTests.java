package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/** Which text the database could not hold: NUL itself, or its JSON escape where it reads as NUL. */
class TextWithoutNulTests {

    @ParameterizedTest
    @ValueSource(strings = {"Al\0ice", "\0", "{\"label\":\"Al\\u0000ice\"}", "\\u0000", "a\\\\\\u0000"})
    void textWithNulOrItsEscapeIsRefused(String text) {
        assertThat(TextWithoutNul.holdsNul(text)).isTrue();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "Alice", "{\"label\":\"Al\\\\u0000ice\"}", "\\\\u0000", "\\u0001", "u0000"})
    void otherTextIsKept(String text) {
        assertThat(TextWithoutNul.holdsNul(text)).isFalse();
    }
}
