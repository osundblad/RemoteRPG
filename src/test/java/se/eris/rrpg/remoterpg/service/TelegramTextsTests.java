package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

class TelegramTextsTests {

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '`', textBlock = """
            Anna Berg             | "Anna Berg"
            Dr. Who               | "Dr. Who"
            example.com           | "example. com"
            https://a.example/x   | "https: a. example/ x"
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
            0x201E, 0x201F, 0x2033, 0x2034, 0x2036, 0x2037, 0x2057, 0x275D, 0x275E, 0x2760, 0x2E42, 0x3003, 0x301D,
            0x301E, 0x301F, 0xFF02, 0x1F676, 0x1F677, 0x1F678})
    void whatLooksLikeAQuotationMarkIsAnApostrophe(int mark) {
        assertThat(TelegramTexts.quoted("a" + Character.toString(mark) + "b")).isEqualTo("\"a'b\"");
    }

    /**
     * Two apostrophes in a row look like a quotation mark too, also with an accent between them, some of which Telegram
     * leaves out; one alone stays as it was written.
     */
    @ParameterizedTest
    @ValueSource(ints = {0x27, 0x60, 0xB4, 0x02B9, 0x02BC, 0x02BD, 0x02BE, 0x02BF, 0x02F4, 0x0384, 0x055A, 0x05F3,
            0x07F4, 0x07F5, 0x1FBD, 0x1FBF, 0x1FFE, 0x2018, 0x2019, 0x2032, 0x2035, 0x275B, 0x275C, 0x275F,
            0xA78B, 0xA78C, 0xFF07, 0xFF40})
    void ofApostrophesInARowTheFirstIsTold(int mark) {
        String one = Character.toString(mark);
        String ring = Character.toString(0x030A);
        assertThat(TelegramTexts.quoted("O" + one + "Brien")).isEqualTo("\"O" + one + "Brien\"");
        assertThat(TelegramTexts.quoted("a" + one + one + "b")).isEqualTo("\"a" + one + "b\"");
        assertThat(TelegramTexts.quoted("a" + one + ring + one + ring + one + "b"))
                .isEqualTo("\"a" + one + "b\"");
        assertThat(TelegramTexts.quoted("a" + one + "\"" + one + "b")).isEqualTo("\"a" + one + "b\"");
    }

    /**
     * An accent over a space or a mark can look like a quotation mark (U+030B, U+030E, U+0315), also over the space
     * that parts an address; over a letter it is part of a name.
     */
    @ParameterizedTest
    @ValueSource(ints = {0x030B, 0x030E, 0x0315})
    void anAccentStaysOverALetterOnly(int mark) {
        String accent = Character.toString(mark);
        assertThat(TelegramTexts.quoted("a " + accent + "b")).isEqualTo("\"a b\"");
        assertThat(TelegramTexts.quoted("Eva." + accent + " b")).isEqualTo("\"Eva. b\"");
        assertThat(TelegramTexts.quoted("Eva." + accent + accent + "b")).isEqualTo("\"Eva. b\"");
        for (String other : List.of("$", "-", "|", "'")) {
            assertThat(TelegramTexts.quoted("a" + other + accent + " b")).isEqualTo("\"a" + other + " b\"");
        }
        assertThat(TelegramTexts.quoted("o" + accent + accent + "b")).isEqualTo("\"o" + accent + accent + "b\"");
        assertThat(TelegramTexts.quoted("1" + accent + "b")).isEqualTo("\"1" + accent + "b\"");
    }

    @Test
    void aCashtagIsPartedToo() {
        assertThat(TelegramTexts.quoted("$ABC")).isEqualTo("\"$ ABC\"");
    }

    @ParameterizedTest
    @ValueSource(strings = {"newbie@example.com", "tag+a.b@mail.example.com", "a+b.com@example.com",
            "First_Last-2@example.co.uk", "abcdefghijklmnopqrstuvwxyz123456789@example.com"})
    void anEmailTelegramTakesForOneIsTold(String email) {
        assertThat(TelegramTexts.isPlainEmail(email)).isTrue();
    }

    /** Telegram makes a web link of the domain of these. */
    @ParameterizedTest
    @ValueSource(strings = {"approve@rpg-users.technology", "abcdefghijklmnopqrstuvwxyz1234567890@example.com",
            "a%b@evil.example", "a@evil.xn--p1ai", "a.b@c.d.e.f.g.h.evil.example", "a@1.2.3.4", "a@example_x.com",
            "rpg-users.com+x@evil.example", "a.com+b.org+c@evil.com", "first.last+tag@example.com",
            "abcdefghijklmnopqrstuvwxyz1.b@example.com", "o'brien@example.com", "a/b@example.com",
            "\"a b\"@example.com", "a@b@example.com", "example.com", ""})
    void anyOtherIsNot(String email) {
        assertThat(TelegramTexts.isPlainEmail(email)).isFalse();
    }

    @Test
    void noEmailIsNone() {
        assertThat(TelegramTexts.isPlainEmail(null)).isFalse();
    }

    /** What has no width does not hide that two marks are in a row, which would look like the end of the quotation. */
    @ParameterizedTest
    @ValueSource(ints = {0xFFFC, 0xFFFF, 0xFDD0, 0x13441, 0x13442, 0x200C, 0x200D})
    void whatHasNoWidthPartsNoMarks(int hidden) {
        String nothing = Character.toString(hidden);
        assertThat(TelegramTexts.quoted("a'" + nothing + "'b")).isEqualTo("\"a'b\"");
        assertThat(TelegramTexts.quoted("a\"" + nothing + nothing + "'b")).isEqualTo("\"a'b\"");
        String nko = Character.toString(0x07F4);
        String accent = Character.toString(0x07EB);
        assertThat(TelegramTexts.quoted("a" + nko + accent + nothing + Character.toString(0x07F5) + "b"))
                .isEqualTo("\"a" + nko + "b\"");
    }

    /** A long row of characters without width is read once: read again from each of them, this would take minutes. */
    @Test
    void aLongRowWithoutWidthIsToldAtOnce() {
        String row = Character.toString(0x200D).repeat(200_000);
        assertThat(assertTimeoutPreemptively(Duration.ofSeconds(10), () -> TelegramTexts.quoted("a" + row + "b")))
                .isEqualTo("\"a" + row + "b\"");
        assertThat(TelegramTexts.quoted("a'" + row + "b" + row + "'c")).isEqualTo("\"a'b'c\"");
    }

    @Test
    void aJoinerBetweenLettersStays() {
        String persian = Character.toString(0x0645) + Character.toString(0x200C) + Character.toString(0x062E);
        assertThat(TelegramTexts.quoted(persian)).isEqualTo('"' + persian + '"');
    }

    /** Letters beyond U+FFFF, two halves each in Java's strings, keep their accents too (Adlam). */
    @Test
    void anAccentStaysOverALetterOfTwoHalves() {
        String name = Character.toString(0x1E900) + Character.toString(0x1E944);
        assertThat(TelegramTexts.quoted(name)).isEqualTo('"' + name + '"');
    }
}
