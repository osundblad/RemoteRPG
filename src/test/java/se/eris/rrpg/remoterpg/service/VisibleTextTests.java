package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/** Names as people see them: what shows as nothing or turns text around is left out. */
class VisibleTextTests {

    /** A name of nothing but what shows as nothing is empty. */
    @ParameterizedTest
    @ValueSource(strings = {"\u00A0", "\u2007", "\u202F", "\u200B", "\u2060", "\uFEFF", "\u3164", "\u115F", "\uFFA0",
            "\u2800", "\u0085", "\u202E", "\u2066\u2069", "\uFE0F", "\uDB40\uDC67", " \u200B \u00A0 ", "\u0001\u007F",
            "\u034F", "\u17B4\u17B5",
            "\u180B", "\u2065", "\uFFF0", "\uDB40\uDC80", "\uDB40\uDC41", "\u00AD"})
    void nothingButWhatShowsAsNothingIsEmpty(String name) {
        assertThat(VisibleText.cleaned(name)).isEmpty();
    }

    @Test
    void aLineBreakPartsWordsAsASpace() {
        assertThat(VisibleText.cleaned("Two\nlines\r\n")).isEqualTo("Two lines");
    }

    @Test
    void nullIsEmpty() {
        assertThat(VisibleText.cleaned(null)).isEmpty();
    }

    /** Direction controls and other control characters go anywhere; a tab or a line break parts words as a space. */
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "a\u202Etxt\u202C.png|atxt.png",
            "\u2067name\u2069|name",
            "a\u200Fb|ab",
            "a\u0000b|ab",
            "a\u0007b|ab",
            "a\tb|a b",
            "a\u000Bb|a b",
            "a\u2028b|a b",
            "\u200B\u00A0 Map \u3164|Map",
            "..\u200B|..",
            "a\u200Bb|ab",
            "Ol\u00ADle|Olle",
            "Ol\u2060le|Olle",
            "Ol\u034Fle|Olle",
            "Olle\u200D|Olle",
            "Olle\uFE0F|Olle",
            "Olle\uDB40\uDC41|Olle",
            "Olle\uDB40\uDC67\uDB40\uDC7F|Olle",
            "\u200DOlle|Olle",
            "st\uDB40\u200B\uDC01aff|staff",
            "a\uD83D|a",
            "\uDC01a|a"})
    void whatShowsAsNothingOrTurnsTextAroundGoes(String name, String seen) {
        assertThat(VisibleText.cleaned(name)).isEqualTo(seen);
    }

    /**
     * Emoji, flags and words with joiners stay whole, at the end too, and so does a variation selector at the end that
     * picks how an ideograph or a Mongolian letter looks.
     */
    @ParameterizedTest
    @ValueSource(strings = {
            "Flag \uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC65\uDB40\uDC6E\uDB40\uDC67\uDB40\uDC7F",
            "Heart \u2764\uFE0F",
            "Coder \uD83D\uDC69\u200D\uD83D\uDCBB",
            "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645",
            "Cafe\u0301",
            "a\uFE0Eb",
            "Name \u845B\uDB40\uDD00",
            "\u1820\u180B",
            "Number 1\uFE0F\u20E3"})
    void emojiFlagsAndJoinedWordsStayWhole(String name) {
        assertThat(VisibleText.cleaned(name)).isEqualTo(name);
    }

    /** A name cleaned again stays as it is. */
    @ParameterizedTest
    @ValueSource(strings = {"st\uDB40\u200B\uDC01aff", " Olle\uDB40\uDC41 ",
            "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC7F\u200B", "a\u202Eb\u0009c",
            "\uD83D\uDC4B\uFE0F x", "x\uFE0F", "\u3164\u115F\u1160"})
    void aNameCleanedAgainStaysAsItIs(String name) {
        assertThat(VisibleText.cleaned(VisibleText.cleaned(name))).isEqualTo(VisibleText.cleaned(name));
    }
}
