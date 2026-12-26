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

    /** What looks like a double quotation mark, so that a name does not seem to end before it does. */
    @ParameterizedTest
    @ValueSource(ints = {0x22, 0xAB, 0xBB, 0x02BA, 0x02DD, 0x02EE, 0x02F5, 0x02F6, 0x05F4, 0x1CD3, 0x201C, 0x201D,
            0x201E, 0x201F, 0x2033, 0x2034, 0x2036, 0x2037, 0x2057, 0x275D, 0x275E, 0x2E42, 0x3003, 0x301D, 0x301E,
            0x301F, 0xFF02, 0x1F676, 0x1F677, 0x1F678})
    void whatLooksLikeAQuotationMarkIsAnApostrophe(int mark) {
        assertThat(TelegramTexts.quoted("a" + Character.toString(mark) + "b")).isEqualTo("\"a'b\"");
    }

    /** Two apostrophes in a row look like a quotation mark too; one alone stays as it was written. */
    @ParameterizedTest
    @ValueSource(ints = {0x27, 0x60, 0xB4, 0x02B9, 0x02BC, 0x05F3, 0x2018, 0x2019, 0x2032, 0x2035, 0xFF07})
    void severalApostrophesAreOne(int mark) {
        String one = Character.toString(mark);
        assertThat(TelegramTexts.quoted("O" + one + "Brien")).isEqualTo("\"O" + one + "Brien\"");
        assertThat(TelegramTexts.quoted("a" + one + one + "b")).isEqualTo("\"a'b\"");
        assertThat(TelegramTexts.quoted("a" + one + "\"" + one + "b")).isEqualTo("\"a'b\"");
    }

    @Test
    void aCashtagIsPartedToo() {
        assertThat(TelegramTexts.quoted("$ABC")).isEqualTo("\"$ ABC\"");
    }

    @ParameterizedTest
    @ValueSource(strings = {"newbie@example.com", "a.b+c@mail.example.com", "First_Last-2@example.co.uk",
            "abcdefghijklmnopqrstuvwxyz123456789@example.com"})
    void anEmailTelegramTakesForOneIsTold(String email) {
        assertThat(TelegramTexts.isPlainEmail(email)).isTrue();
    }

    /** Telegram makes a web link of the domain of these. */
    @ParameterizedTest
    @ValueSource(strings = {"approve@rpg-users.technology", "abcdefghijklmnopqrstuvwxyz1234567890@example.com",
            "a%b@evil.example", "a@evil.xn--p1ai", "a.b@c.d.e.f.g.h.evil.example", "a@1.2.3.4", "a@example_x.com",
            "abcdefghijklmnopqrstuvwxyz1.b@example.com", "o'brien@example.com", "a/b@example.com",
            "\"a b\"@example.com", "a@b@example.com", "example.com", ""})
    void anyOtherIsNot(String email) {
        assertThat(TelegramTexts.isPlainEmail(email)).isFalse();
    }

    @Test
    void noEmailIsNone() {
        assertThat(TelegramTexts.isPlainEmail(null)).isFalse();
    }
}
