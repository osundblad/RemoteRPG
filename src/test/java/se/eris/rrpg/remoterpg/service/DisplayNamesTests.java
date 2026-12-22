package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;


class DisplayNamesTests {

    @Test
    void trimsLeadingAndTrailingWhitespace_andFoldsTheInside() {
        assertThat(DisplayNames.clean("  Olle  Sundblad \u0009")).isEqualTo("Olle Sundblad");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   "})
    void refusesAnEmptyName(String name) {
        refused(() -> DisplayNames.clean(name), HttpStatus.BAD_REQUEST, "A name has 1-50 characters");
    }

    /** A name loses what turns text around, and one of nothing that shows is refused as empty. */
    @Test
    void leavesOutDirectionControls_andRefusesANameOfNothingThatShows() {
        assertThat(DisplayNames.clean("\u202Enimda\u202C Olle")).isEqualTo("nimda Olle");
        refused(() -> DisplayNames.clean("\u200B\u3164"), HttpStatus.BAD_REQUEST, "A name has 1-50 characters");
        refused(() -> DisplayNames.clean("\u200D\uFFF9\u115F"), HttpStatus.BAD_REQUEST, "A name has 1-50 characters");
    }

    @Test
    void refusesALongName() {
        assertThat(DisplayNames.clean("x".repeat(DisplayNames.MAX_LENGTH))).hasSize(DisplayNames.MAX_LENGTH);
        refused(() -> DisplayNames.clean("x".repeat(DisplayNames.MAX_LENGTH + 1)),
                HttpStatus.BAD_REQUEST, "A name has 1-50 characters");
    }

    /** What a name is kept as: composed, blanks folded, invisible characters only where they take part. */
    @Nested
    class Tidied {

        /** The invisible characters that take part in nothing where they are, and the other format characters. */
        @ParameterizedTest(name = "[{index}] {0}")
        @CsvSource(delimiter = '|', value = {
                "joiner between letters|Ol\u200Dle|Olle",
                "non-joiner between Latin letters|Ol\u200Cle|Olle",
                "joiner after an emoji, before a letter|\uD83D\uDE00\u200Dx|\uD83D\uDE00x",
                "selector after a letter|Ol\uFE0Fle|Olle",
                "ideographic selector after a letter|Ol\uDB40\uDD00le|Olle",
                "Mongolian selector after a Latin letter|Ol\u180Ble|Olle",
                "tags without a flag|Ol\uDB40\uDC67\uDB40\uDC7Fle|Olle",
                "tags after a flag, not ended|\uD83C\uDFF4\uDB40\uDC67x|\uD83C\uDFF4x",
                "interlinear annotation|Ol\uFFF9l\uFFFAe\uFFFB|Olle",
                "Arabic number sign|\u0600Olle|Olle",
                "Arabic end of ayah|Ol\u06DDle|Olle",
                "Syriac abbreviation mark|Ol\u070Fle|Olle",
                "Kaithi number sign|Ol\uD804\uDCBDle|Olle",
                "Egyptian hieroglyph control|Ol\uD80D\uDC30le\uD80D\uDC3F|Olle",
                "Hangul leading filler before no vowel|Ol\u115Fle|Olle",
                "Hangul vowel filler after no consonant|Ol\u1160le|Olle",
                "a no-break space|Olle\u00A0Sundblad|Olle Sundblad",
                "an ideographic space and a space|Olle\u3000 Sundblad|Olle Sundblad",
                "a filler that looks blank|Olle\u3164Sundblad|Olle Sundblad",
                "two spaces|Olle  Sundblad|Olle Sundblad",
                "a decomposed letter|Zoe\u0308|Zo\u00EB",
                "a direction control|\u202EOlle|Olle"})
        void leavesOutWhatTakesPartInNothing(String what, String name, String kept) {
            assertThat(DisplayNames.tidied(name)).isEqualTo(kept);
        }

        /** The invisible characters where they take part in what is shown, at the end of the name too. */
        @ParameterizedTest(name = "[{index}] {0}")
        @CsvSource(delimiter = '|', value = {
                "joined emoji|Coder \uD83D\uDC69\u200D\uD83D\uDCBB",
                "joined emoji with a skin tone|\uD83D\uDC69\uD83C\uDFFD\u200D\uD83D\uDCBB",
                "Persian word with a non-joiner|\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645",
                "Hindi non-joiner after a virama|\u0915\u094D\u200C\u0937",
                "Sinhala joiner after a virama|\u0DC1\u0DCA\u200D\u0DBB\u0DD3",
                "emoji selector|Heart \u2764\uFE0F",
                "keycap|Number \u0031\uFE0F\u20E3",
                "flag of a region|Flag \uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC65"
                        + "\uDB40\uDC6E\uDB40\uDC67\uDB40\uDC7F",
                "ideographic variation sequence at the end|Name \u845B\uDB40\uDD00",
                "standardized variant of an ideograph|\u8279\uFE00",
                "Mongolian free variation selector at the end|\u1820\u180B",
                "old Korean syllable|a\u1100\u1160b",
                "old Korean syllable with the leading filler|a\u115F\u1161b"})
        void keepsWhatTakesPart(String what, String name) {
            assertThat(DisplayNames.tidied(name)).isEqualTo(name);
        }

        /** A name tidied again stays as it is, also when leaving one character out brings two others together. */
        @ParameterizedTest
        @ValueSource(strings = {"\uD83D\uDE00\u200C\u200D\uD83D\uDE00", "a\u0301\u200D\u0301b", " Olle \u200D ",
                "x\u00A0\u200B\u00A0y", "\uD83C\uDFF4\uDB40\uDC67\uDB40\uDC7F\u200B", "a\u115F\u1160b",
                "\u0627\u200C\u200C\u0628", "e\u200D\u0301"})
        void aNameTidiedAgainStaysAsItIs(String name) {
            assertThat(DisplayNames.tidied(DisplayNames.tidied(name))).isEqualTo(DisplayNames.tidied(name));
        }
    }

    /** What names are compared by: two that show the same have the same key. */
    @Nested
    class Key {

        @ParameterizedTest(name = "[{index}] {0}")
        @CsvSource(delimiter = '|', value = {
                "case|Bob|BOB",
                "a decomposed letter|Zo\u00EB|Zoe\u0308",
                "a no-break space|Olle Sundblad|Olle\u00A0Sundblad",
                "two spaces|Olle Sundblad|Olle  Sundblad",
                "a joiner between letters|Olle|Ol\u200Dle",
                "a tag|Olle|Ol\uDB40\uDC41le",
                "an emoji selector|Heart \u2764|Heart \u2764\uFE0F",
                "joined emoji|\uD83D\uDC69\uD83D\uDCBB|\uD83D\uDC69\u200D\uD83D\uDCBB",
                "a sharp s|Strasse|Stra\u00DFe",
                "full-width letters|Bob|\uFF22\uFF4F\uFF42",
                "a ligature|fin|\uFB01n",
                "a dotless i|Bill|B\u0131ll",
                "a superscript digit|Bob 2|Bob \u00B2",
                "a format character|Olle|Ol\uFFF9le"})
        void namesThatShowTheSameHaveTheSameKey(String what, String name, String alike) {
            assertThat(DisplayNames.key(alike)).isEqualTo(DisplayNames.key(name));
        }

        @ParameterizedTest
        @CsvSource(delimiter = '|', value = {"Olle|Olle 2", "Bob|Bo b", "Ann|Anna", "Zoe|Zo\u00EB"})
        void namesThatShowDifferentlyHaveDifferentKeys(String name, String other) {
            assertThat(DisplayNames.key(other)).isNotEqualTo(DisplayNames.key(name));
        }

        @Test
        void aKeyIsLowerCaseAndTidied() {
            assertThat(DisplayNames.key("  Olle\u00A0SUNDBLAD\u200D ")).isEqualTo("olle sundblad");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"Admin", "admin", "Site Administrator", "SuperAdmin", "TheAdminBob", "Moderator",
            "Staff", "the staff", "root", "System", "Adm\u00EDn", "4dmin", "@dm1n", "a d m i n", "a.d.m.i.n", "ADM!N",
            "m0derat0r", "5taff", "r00t", "5y5tem", "\u00C4d\u00ADm\u00EDn",
            // Cyrillic and Greek lookalikes: A (Cyrillic), A (Greek), i, o, e, a, s, y
            "\u0410dmin", "\u0391dmin", "Adm\u0456n", "M\u043Ed\u0435r\u0430t\u043Er", "\u0455taff",
            "r\u043E\u043Et", "\u0455\u0443\u0455t\u0435m", "\u0410\u0501\u043C\u0456\u043D",
            // Invisible characters inside a word: joiners, selectors, tags, Hangul fillers, format characters
            "st\u200Daff", "St\u200Caff", "Sys\uFE0Ftem", "ro\uDB40\uDC67ot", "Ro\u115Fot", "St\uFFF9aff",
            "sta\u0600ff", "Roo\uD80D\uDC30t", "sy\u180Bstem", "the st\u200Daff team",
            // Latin lookalikes: dotless i, o with stroke, Latin alpha, small capitals
            "Adm\u0131n", "R\u00F8\u00F8t", "\u0251dmin", "\u1D00\u1D05\u1D0D\u026A\u0274", "Moder\u0251tor",
            "\u0280oot", "\uA731taff", "Sy\uA731tem"})
    void seesAdminsInDisguise(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"Olle", "Staffan", "Grootbeard", "Ecosystem Druid", "Rootsy", "Mina", "Damien", "Dana",
            "\u00C5sa", "Gandalf the Grey", "GM Bob", "\u0414\u043C\u0438\u0442\u0440\u0438\u0439",
            "\u0391\u03BB\u03AD\u03BE\u03B1\u03BD\u03B4\u03C1\u03BF\u03C2", "\u041C\u0430\u0440\u0438\u044F",
            "Bj\u00F8rn", "\u0130lkay", "St\u200Daffan"})
    void letsOrdinaryNamesBe(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isFalse();
    }

    @Test
    void keepsAdminNamesForAdmins() {
        assertThat(DisplayNames.checked(" Admin Olle ", true)).isEqualTo("Admin Olle");
        refused(() -> DisplayNames.checked("Admin Olle", false), HttpStatus.BAD_REQUEST, "only for admins");
        assertThat(DisplayNames.checked("Olle", false)).isEqualTo("Olle");
    }

    /** What is checked is what is kept: a joiner that hid an admin's word is gone from the name kept too. */
    @Test
    void checksAndKeepsTheTidiedName() {
        assertThat(DisplayNames.checked("Ol\u200Dle\u00A0 Sundblad", false)).isEqualTo("Olle Sundblad");
        refused(() -> DisplayNames.checked("st\u200Daff", false), HttpStatus.BAD_REQUEST, "only for admins");
    }
}
