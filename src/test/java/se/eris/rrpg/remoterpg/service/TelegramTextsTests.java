package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class TelegramTextsTests {

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '`', textBlock = """
            Anna Berg             | "Anna Berg"
            Dr. Who               | "Dr. Who"
            example.com           | "example. com"
            https://a.example/x   | "https: / / a. example/ x"
            @somebody #tag /start | "@ somebody # tag / start"
            the "best" one        | "the 'best' one"
            """)
    void aNameIsQuoted_andHoldsNoAddress(String name, String told) {
        assertThat(TelegramTexts.quoted(name)).isEqualTo(told);
    }

    /** The marks and dots of other alphabets, which are read as the usual ones. */
    @Test
    void theOtherQuotationMarksAndDotsCountToo() {
        String left = Character.toString(0x201C);
        String wideDot = Character.toString(0xFF0E);
        assertThat(TelegramTexts.quoted(left + "a" + wideDot + "b")).isEqualTo("\"'a" + wideDot + " b\"");
        assertThat(TelegramTexts.quoted("one\ntwo")).isEqualTo("\"one two\"");
    }

    @ParameterizedTest
    @ValueSource(strings = {"newbie@example.com", "a.b+c@mail.example.com"})
    void anOrdinaryEmailIsTold(String email) {
        assertThat(TelegramTexts.isPlainEmail(email)).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"a/b@example.com", "\"a b\"@example.com", "example.com"})
    void anyOtherIsNot(String email) {
        assertThat(TelegramTexts.isPlainEmail(email)).isFalse();
        assertThat(TelegramTexts.isPlainEmail(null)).isFalse();
    }
}
