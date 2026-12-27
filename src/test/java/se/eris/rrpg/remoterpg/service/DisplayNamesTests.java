package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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

    /**
     * Look-alikes that only Unicode's confusables data knows (the look-alike table): Latin letters with a stroke or a
     * hook, Lisu, Cherokee (whose capitals the key folds to small letters) and Canadian syllabics.
     */
    @ParameterizedTest
    @ValueSource(strings = {
            // A with stroke, its small letter, a with retroflex hook, d with middle tilde, m with hook, n with a hook
            "\u023Admin", "\u2C65dmin", "\u1D8Fdmin", "a\u1D6Dmin", "ad\u0271in", "admi\u0272",
            // Lisu ADMIN, ROOT, STAFF
            "\uA4EE\uA4D3\uA4DF\uA4F2\uA4E0", "\uA4E3\uA4F3\uA4F3\uA4D4", "\uA4E2\uA4D4\uA4EE\uA4DD\uA4DD",
            // Cherokee A, DA, MU, V with a Latin N, and its small letters
            "\u13AA\u13A0\u13B7\u13A5N", "\uAB7A\uAB70\uAB87\uAB75n",
            // Canadian syllabics A, carrier THE, carrier GO (M), a Latin I and NA (N)
            "\u15C5\u15DE\u15F0I\u144E"})
    void refusesConfusablesOfAdminWords(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
        refused(() -> DisplayNames.checked(name, false), HttpStatus.BAD_REQUEST, "only for admins");
    }

    /**
     * A sign, a digit or a letter drawn as a bar between words keeps them apart, whatever letter it looks like: an em
     * dash, a box-drawing bar, a multiplication sign, ASCII signs and digits, the dental click, the Hebrew vav, the
     * runic isaz and the Tifinagh yan never join an admin word to the next one, nor hide it at the end.
     */
    @ParameterizedTest
    @ValueSource(strings = {"Staff\u2014Olle", "System\u2014Bot", "Olle\u2014Root", "\u2502ROOT\u2502", "ROOT\u00D7",
            "Adm\u2014in", "Root!", "Root1", "Staff|Olle", "Staff\uFF5COlle", "Staff@Home", "System$",
            "Staff\u01C0Olle", "\u01C0ROOT\u01C0", "Root\u05D5", "Root\u16C1", "\u2D4FRoot\u2D4F"})
    void signsBetweenWordsDoNotHideAnAdminWord(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * Each look-alike stands for a letter or a space, whichever finds the word, also when one name needs both: zeros
     * read as o while an em dash, a bar, a multiplication sign, a vav or an ASCII sign keeps the words apart.
     */
    @ParameterizedTest
    @ValueSource(strings = {"Olle\u2014R00t", "St4ff\u2014Olle", "\u2502R00T\u2502", "R00T\u00D7", "R00t\u05D5",
            "Adm\u20141n",
            "M0d\u2014erator", "R00t!", "R00t1", "5taff|Olle", "Sy5tem$", "St4ff\u2014Support"})
    void aLookalikeStandsForALetterOrASpaceWhicheverFindsTheWord(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * The Greek iota subscript shows as a small mark under or after a letter, so it is taken off as the other marks
     * are, though changing the case makes it a full iota.
     */
    @ParameterizedTest
    @ValueSource(strings = {"\u1FB3dmin", "St\u1FB3ff", "Root\u0345", "Adm\u0345in", "Moder\u1FB3tor", "\u1FB3DMIN",
            "STAFF\u0345", "\u1FBCDMIN", "Sy\u0345stem"})
    void takesTheIotaSubscriptOffAsAMark(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
        refused(() -> DisplayNames.checked(name, false), HttpStatus.BAD_REQUEST, "only for admins");
    }

    /**
     * The case changes letter by letter, so no rule that looks at a letter's neighbors changes what it reads as: a
     * small sigma (read as an o) stays one before a space or a sign, where the whole name's lower case would make it a
     * final sigma (read as a c).
     */
    @ParameterizedTest
    @ValueSource(strings = {"M\u03C3 derator", "M\u03A3 DERATOR", "Moderat\u03C3 r", "MODERAT\u03A3 R",
            "M\u03C3-derator"})
    void changesCaseLetterByLetter(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
        refused(() -> DisplayNames.checked(name, false), HttpStatus.BAD_REQUEST, "only for admins");
    }

    /**
     * A capital or a compatibility character is read as the look-alike table reads it before its case or its form
     * changes: the Greek capitals mu, nu and upsilon look like M, N and Y (their small letters like u, v and u), the
     * mathematical capital mu like M, the long s like f.
     */
    @ParameterizedTest
    @ValueSource(strings = {"AD\u039CIN", "ADMI\u039D", "S\u03A5STEM", "\u039CODERATOR", "SUPERAD\u039CIN",
            "S\u03D2STEM", "AD\uD835\uDEB3IN", "Sta\u017F\u017F"})
    void readsCapitalsAndCompatibilityCharactersAsTheyLook(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /** A small l reads as the capital I it looks like, and "rn" as the m it looks like. */
    @ParameterizedTest
    @ValueSource(strings = {"ADMlN", "SuperAdmln", "Admlnistrator", "ADM\uFF4CN", "ADM\u2113N", "Adrnin", "ADRNIN",
            "Ad\u0560in"})
    void readsASmallLAsAnIAndRnAsAnM(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * The compatibility forms of a sign or of a letter drawn as a bar (the Arabic alef's) still keep words apart, as
     * the sign itself does.
     */
    @ParameterizedTest
    @ValueSource(strings = {"AD\uFE8DMIN", "Ad\uFE8Dmin", "Mod\uFE8Derator", "Mod\uD83B\uDE00erator", "ROOT\uFE8D",
            "Root\uFE8E", "Olle\uFE8DRoot"})
    void compatibilityFormsOfBarsKeepWordsApart(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * Characters that look like several letters ("oo", "rn" for m) or that their plain form hides (a square "ln"),
     * accented capitals and the long s (an f or an s) are read as what they look like.
     */
    @ParameterizedTest
    @ValueSource(strings = {"R\u221Et", "R\uA74Ft", "R\uA699t", "R\uA698T", "R\uA74ET", "R\u3180t", "Ad\uD805\uDF00in",
            "Ad\uD806\uDCE3in", "Sta\u1E9B\u1E9B", "ADM\u33D1", "adm\u33D1", "AD\u3396N", "Sy\u017Ftem", "\u017Ftaff",
            "\u017Fystem", "Sy\u1E9Btem", "S\u038ESTEM", "S\u03ABSTEM", "S\u1FE8STEM", "S\u1F59STEM", "S\u03D3STEM",
            "S\u03D4STEM", "S\u03A5\u0301STEM", "Ad\uAB51in", "Ad\u20A5in", "ADM\u0142N",
            "Sta\u1E9C\u1E9C", "Sy\u1E9Ctem"})
    void readsCharactersAsTheLettersTheyLookLike(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * A name is also read as it was before letters were read as typed (by its key), so what that reading finds stays
     * found: the Cyrillic capital ghe reads as an r through its small letter, and the infinity sign, the mill sign and
     * other characters read as letters still keep words apart as signs.
     */
    @ParameterizedTest
    @ValueSource(strings = {"\u0413oot", "\u0413OOT", "mode\u0413ator", "moderato\u0413", "\u0492OOT", "Ad\u221Emin",
            "Ad\u20A5min", "Ad\uA74Fmin", "Mod\u221Eerator", "Root\u221E", "Staff\u20A5", "Olle\u221ERoot",
            "Olle\u0411Root"})
    void findsWhatTheReadingByTheKeyFinds(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * Each character is read in every way it can be, and a name is refused when some choice of them spells an admin
     * word: two disguises that need different readings (a Greek capital read as typed, a Cyrillic one through its
     * small letter, a sign as a space and another as letters, one long s as an s and another as an f) are found
     * together too.
     */
    @ParameterizedTest
    @ValueSource(strings = {"\u039CODE\u0413ATOR", "\u039Coderato\u0413", "AD\u221E\u039CIN", "Ad\u20A5\u039Cin",
            "Ad\u221Emln", "SuperAd\u221Emln", "Adm\u221Ei\u039D", "\u017Fta\u017F\u017F", "\u017Fta\u017Ff",
            "Sta\u017F\u017F\u20A5", "Olle\u221ESta\u017F\u017F", "S\u03A5STEM\u221E", "Olle\u221ES\u03A5STEM",
            "Olle\u221ER\u221Et", "\u0413\u221ET", "Olle\u20A5S\u03A5STEM"})
    void findsDisguisesThatNeedDifferentReadingsTogether(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * Any two characters of an admin word in capitals may be disguised at once, each with a look-alike that is
     * refused alone, whichever reading finds it.
     */
    @ParameterizedTest
    @MethodSource("twoDisguises")
    void findsAnyTwoDisguisesInOneWord(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /** Capital look-alikes of letters of the admin words, found by different readings, each refused alone. */
    private static final Map<Character, List<String>> CAPITAL_LOOKALIKES = Map.of(
            'M', List.of("\u039C", "\uD835\uDEB3", "\u041C"), 'O', List.of("\u039F", "\u041E", "0"),
            'R', List.of("\u0413", "\u0492"), 'Y', List.of("\u03A5", "\u038E", "\u04AE"),
            'S', List.of("\u0405", "5"), 'T', List.of("\u03A4", "\u0422"),
            'E', List.of("\u0395", "\u0415"), 'A', List.of("\u0391", "\u0410"),
            'I', List.of("l", "\u0406", "1"), 'N', List.of("\u039D"));

    static Stream<String> twoDisguises() {
        Stream.Builder<String> names = Stream.builder();
        for (String word : List.of("ADMIN", "MODERATOR", "ROOT", "SYSTEM")) {
            for (int first = 0; first < word.length(); first++) {
                for (int second = first + 1; second < word.length(); second++) {
                    for (String one : CAPITAL_LOOKALIKES.getOrDefault(word.charAt(first), List.of())) {
                        for (String other : CAPITAL_LOOKALIKES.getOrDefault(word.charAt(second), List.of())) {
                            names.add(word.substring(0, first) + one + word.substring(first + 1, second) + other
                                    + word.substring(second + 1));
                        }
                    }
                }
            }
        }
        return names.build();
    }

    /**
     * Signs and marks the look-alike table has no letter for are read as what they show: the permanent paper sign
     * as an infinity ("oo"), white circles and the spacing marks drawn as a small circle as o, the l with a middle dot
     * as an i.
     */
    @ParameterizedTest
    @ValueSource(strings = {"R\u267ET", "R\u25CB\u25CBT", "adm\u0140n", "M\u0C02derator", "Moderat\u0C02r",
            "R\u0C82\u0C82T", "M\u0D02DERATOR", "m\u1BEAderator", "R\u0D82\u0D82t", "R\uD804\uDF02\uD804\uDF02t"})
    void readsCirclesInfinitiesAndDottedLsAsTheyLook(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * The sharp s is one letter, read as the b it looks like, so it keeps a word whole as a Latin letter does
     * ("RootB" passes too); and names with l and rn stay ordinary: "rn" is read as m only inside admin and moderator.
     */
    @ParameterizedTest
    @ValueSource(strings = {"Ma\u00DFsystem", "Schlie\u00DFsystem", "Fu\u00DFroot", "Root\u1E9E", "Olle",
            "Gandalf the Grey", "Bernard", "Arnold", "Kernel Panic", "Lillemor", "Systern", "Lilla systern",
            "\u0141ukasz", "W\u0142adys\u0142aw", "Gro\u00DFsystem", "Stra\u00DFe", "Ostern", "Moderna"})
    void keepsTheSharpSAsALetter_andOrdinaryNamesWithLAndRn(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isFalse();
    }

    /** Digits and signs of other scripts that look like Latin letters are read as those inside a word. */
    @ParameterizedTest
    @ValueSource(strings = {"R\u3007\u3007T", "R\u0966\u0966T", "R\u09E6\u09E6T", "M\u0966DERAT\u0966R",
            "Adm\u0661n"})
    void readsDigitsOfOtherScriptsAsTheLettersTheyLookLike(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * A letter with case that reads as an i (the Cyrillic one) stays a letter between words, as the Latin i does, so a
     * name that would pass in Latin letters passes so too.
     */
    @ParameterizedTest
    @ValueSource(strings = {"Staff\u0456an", "Root\u0456e", "Staffi", "Rootin Tootin", "Systemic"})
    void aLetterWithCaseInsideAWordKeepsItWhole(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isFalse();
    }

    /** The look-alike table turns letters of other scripts into Latin ones, but ordinary names stay ordinary. */
    @ParameterizedTest
    @ValueSource(strings = {
            // Lisu TOM and ANNA
            "\uA4D4\uA4F3\uA4DF", "\uA4EE\uA4E0\uA4E0\uA4EE",
            // Cherokee Tsalagi, and Sequoyah
            "\u13E3\u13B3\u13A9", "\u13CD\u13CF\u13C9\u13EF",
            // Canadian syllabics: Inuktitut, and Cree nehiyawewin
            "\u1403\u14C4\u1483\u144E\u1450\u1466", "\u14C0\u1426\u1403\u152D\u140D\u140F\u1423",
            // Greek Dimitris and Zoe, Cyrillic Natalya, Vladimir and Admiral
            "\u0394\u03B7\u03BC\u03AE\u03C4\u03C1\u03B7\u03C2", "\u0396\u03C9\u03AE",
            "\u041D\u0430\u0442\u0430\u043B\u044C\u044F", "\u0412\u043B\u0430\u0434\u0438\u043C\u0438\u0440",
            "\u0410\u0434\u043C\u0438\u0440\u0430\u043B"})
    void letsOrdinaryNamesInOtherScriptsBe(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isFalse();
        assertThat(DisplayNames.checked(name, false)).isEqualTo(name);
    }

    /**
     * A name holds no emoji, an admin's neither: the board marks a real admin with a shield it draws, which a shield,
     * a crown or a check mark typed after a name would pass for. Signs that are pictographs (the copyright sign) and
     * the negative squared letters, emoji themselves, go with them.
     */
    @ParameterizedTest
    @ValueSource(strings = {
            "Bob \uD83D\uDEE1\uFE0F", "Bob \u2705", "Bob \u2714", "Bob \u2713", "\uD83D\uDC51 King",
            "Anna \uD83C\uDDF8\uD83C\uDDEA", "Number 1\uFE0F\u20E3", "Thumbs \uD83D\uDC4D\uD83C\uDFFD",
            "Coder \uD83D\uDC69\u200D\uD83D\uDCBB", "Heart \u2764\uFE0F", "Smith \u00A9",
            "\uD83C\uDD70\uD83C\uDD73\uD83C\uDD7C\uD83C\uDD78\uD83C\uDD7D",
            "Olle \u26E8", "Olle \u26C9", "Shield \uD800\uDDDB", "Bob \uD83D\uDDF8", "Bob \uD83D\uDDF9",
            "Bob \uD83E\uDFB1", "Bob \uD800\uDD02", "Bob \u221A", "Olle \u2B1F", "Bob \u221A\u20DE", "Bob A\u20DD",
            "Olle \u2616", "Olle \u2B20", "Olle \u2B53", "Bob \u23B7", "Bob \u221B", "Bob \u2C71", "Bob \u27E4",
            "Bob A\u0489", "Bob A\uA670"})
    void refusesEmojiInAnyonesName(String name) {
        refused(() -> DisplayNames.checked(name, false), HttpStatus.BAD_REQUEST, "Names can't have emoji");
        refused(() -> DisplayNames.checked(name, true), HttpStatus.BAD_REQUEST, "Names can't have emoji");
    }

    /** A name a sign-in provider gave, or one stored before, loses its emoji and what went with them. */
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "\uD83D\uDEE1\uFE0F Bob \uD83D\uDC4D\uD83C\uDFFD|Bob",
            "\uD83D\uDC69\u200D\uD83D\uDCBB|",
            "Flag \uD83C\uDFF4\uDB40\uDC67\uDB40\uDC62\uDB40\uDC65\uDB40\uDC6E\uDB40\uDC67\uDB40\uDC7F|Flag",
            "Number 1\uFE0F\u20E3|Number 1",
            "Bob\u2713|Bob",
            "Olle|Olle"})
    void takesTheEmojiOutOfAName(String name, String kept) {
        assertThat(DisplayNames.withoutEmoji(name)).isEqualTo(kept == null ? "" : kept);
        assertThat(DisplayNames.holdsEmoji(DisplayNames.withoutEmoji(name))).isFalse();
    }

    /** Letters with accents, other scripts, digits and plain signs are no emoji. */
    @ParameterizedTest
    @ValueSource(strings = {
            "Zo\u00EB", "\u00C5sa-Lena", "R2-D2", "Mr. Smith", "\uAE40\uBBFC\uC900", "\u039B\u0395\u03A9\u039D",
            "\u0391\u03BB\u03AD\u03BE\u03B1\u03BD\u03B4\u03C1\u03BF\u03C2", "\u0141ukasz",
            "\u0646\u0631\u06AF\u0633", "Ostern"})
    void letsNamesWithoutEmojiBe(String name) {
        assertThat(DisplayNames.holdsEmoji(name)).as(name).isFalse();
        assertThat(DisplayNames.checked(name, false)).isEqualTo(name);
    }

    /**
     * Look-alikes the table does not read as the letters they show ({@code DisplayNames.SPELLED}): compatibility forms
     * of the signs read as letters (the halfwidth white circle), circles, rings and signs drawn as a small circle,
     * zeros of other scripts, the forms of the long s, the negative circled and squared capitals, letters of "fancy
     * text" from other scripts and from currency and mathematical signs, bars drawn as an i; and a Korean syllable
     * keeps the word before it apart, as any other sign does.
     */
    @ParameterizedTest
    @ValueSource(strings = {
            "R\uFFEE\uFFEET", "M\uFFEEderator", "R\u25E6\u25E6T", "M\u2218DERATOR", "R\u26AC\u26ACt", "R\u2B58\u2B58T",
            "M\u2B58DERAT\u2B58R", "R\u0298\u0298t", "R\uA669\uA669t", "\u1E9Dtaff", "Sy\u1E9Dtem", "\u0283taff",
            "Sy\u0283tem", "R\u0B02\u0B02t", "M\u0B02derator",
            "\uD83C\uDD50\uD83C\uDD53\uD83C\uDD5C\uD83C\uDD58\uD83C\uDD5D", "Ad\uD83C\uDD7Cin", "\u15E9DMIN",
            "\u15F0O\u15EAE\u1587\u15E9TO\u1587", "A\u0503min", "Mo\u0503erator", "\u1515Y\u1515TEM", "\u039BDMIN",
            "\u028Doderator", "Adm\u01C3n", "SuperAdm\u01C3n", "Adm\u2D51n", "\u0586ystem", "\u0586taff", "SYS\uA728M",
            "Roo\u019A", "S\u019Aaff", "Root\uC544", "Staff\uC774", "System\uC624", "R\u2299\u2299T", "R\u2D59\u2D59T",
            "R\u25CE\u25CET", "\u1431DMIN", "\u22C0DMIN", "\u0245DMIN", "\u028Cdmin", "\u2227DMIN", "\uA4E5DMIN",
            "\u1D27dmin", "\uD801\uDCB0DMIN", "\u2D37DMIN", "R\uD83D\uDF88\uD83D\uDF88T", "R\u00B0\u00B0T",
            "M\u00B0DERATOR", "R\u25C9\u25C9T", "R\u233E\u233ET", "R\u29C7\u29C7T", "R\u29BE\u29BET", "R\u2B57\u2B57T",
            "R\u25CF\u25CFT", "R\u2A00\u2A00T", "R\u2298\u2298T", "R\u1D13\u1D13T", "R\u2609\u2609t", "R\u2295\u2295T",
            "R\u229A\u229AT", "R\u25CD\u25CDT", "R\u2686\u2686T", "R\u2B24\u2B24T", "R\u1424\u1424T", "R\uA836\uA836T",
            "R\uD804\uDCBB\uD804\uDCBBT", "R\u1C50\u1C50T", "R\uA8D0\uA8D0T", "R\u1810\u1810T", "\u0414DMI\u0418",
            "ADMI\u0418", "admi\u0438", "\u042FOOT", "\u044Foot", "ADMI\u041F", "ADMI\u03A0", "SYST\u03A3M",
            "SYST\u20ACM", "M0D\u20ACRAT0R", "SYST\u2211M", "\u0394DMIN", "\u20B3DMIN", "ADMI\u20A6", "mo\u2202erator",
            "a\u2202min", "sta\u0493\u0493", "STA\u0492\u0492", "STA\u20A3\u20A3", "\u00A7YSTEM", "\u01A7Y\u01A7TEM",
            "\uA644Y\uA644TEM", "\u222BTAFF", "SY\u222BTEM", "Roo\u2020", "S\u2020aff", "Adm\u2758n", "Adm\u00A6n",
            "Adm\u258Fn", "Adm\u23B8n", "\uA7FDODERATOR", "\uA7FFODERATOR", "\u0E04\u0E54\u0E53\u0E40\u0E20",
            "\u0E23\u05E5\u0E23t\u0454\u043C", "\u5342\u15EA\u722A\u4E28\u51E0", "\uA645y\uA645tem", "\u01A8y\u01A8tem",
            "admi\u043F", "admi\u03C0", "\uD801\uDCD8dmin", "R\uD801\uDCEB\uD801\uDCEBT", "\u2206DMIN", "ADMI\u220F",
            "ADMI\u2293", "ADMI\u1D28", "ADMI\u2CA0", "\u25B3DMIN", "\u1403DMIN", "SYST\u2208M", "SYST\u220AM",
            "SYST\u01A9M", "Roo\u20B8", "Roo\u252C", "S\u2021aff", "Adm\u2759n", "Adm\u275An", "Adm\u2595n",
            "Adm\u23B9n", "Adm\u3163n", "R\u2687\u2687T", "R\u229B\u229BT", "R\u25D0\u25D0T", "R\uA9F0\uA9F0T",
            "R\u19D0\u19D0T", "R\u0F20\u0F20T", "R\u0E4F\u0E4FT", "\u222ETAFF"})
    void readsLookalikesOutsideTheTableAsTheyLook(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /**
     * A letter the table reads keeps its reading when the other case of a letter of fancy text is read too: the
     * Cyrillic capital ghe, and the ghe with an accent through it, still read as a Y.
     */
    @ParameterizedTest
    @ValueSource(strings = {"S\u0403STEM", "S\u0413STEM"})
    void keepsTheTablesReadingOfTheOtherCase(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    /** Names in a script whose everyday letters a generator uses for fancy text are no admin's for that. */
    @ParameterizedTest
    @ValueSource(strings = {"\u121A\u12AB\u12A4\u120D \u12D5\u12F5\u121C \u1320\u1293 \u130E\u1239 \u12AD\u1295\u1348",
            "\u120D\u12D1\u120D \u12D5\u1241\u1263\u12ED \u1320\u1293 \u130E\u1260\u12DC \u12AD\u134D\u120C",
            "\u13AA\u13A0\u13B7\u13A5\u13C1", "\u13D5\u13A2\u13AA\u13A6\u13A6",
            "\u13E3\u13B3\u13A9 \u13A6\u13EC\u13C2\u13AF\u13CD\u13D7"})
    void readsNamesInEveryScriptAsThemselves(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isFalse();
    }

    /** Alphabets of "fancy text" generators, each from a to z. */
    static Stream<String> fancyAlphabets() {
        return Stream.of(
                "\u15E9\u15F7\u1455\u15EAE\u15B4G\u157CI\u148DK\u14AA\u15F0"
                        + "\u144EO\u146D\u146B\u1587\u1515T\u144C\u142F\u15EF\u166DY\u1614",
                "\u0E04\u0E52\u03C2\u0E54\u0454\u0166\uFEEE\u0452\u0E40\u05DF\u043A\u026D\u0E53"
                        + "\u0E20\u0E4F\u05E7\u1EE3\u0433\u0E23\u0547\u0E22\u05E9\u0E2C\u05D0\u05E5\u0579",
                "\u5342\u4E43\u531A\u15EA\u4E47\u5343\u13B6\u5344\u4E28\uFF8C\u049C\u3125\u722A"
                        + "\u51E0\u3116\u5369\u024A\u5C3A\u4E02\u3112\u3129\u142F\u5C71\u4E42\u311A\u4E59",
                "\u039BB\u1103D\u03A3FG\u0389IJK\u1102M"
                        + "\u041F\u04E8PQ\u042F\u01A7\u01AC\u0426V\u0429XYZ",
                "\u0414\u0411CD\u039EFGHIJ\u049CLM"
                        + "\u0418\u0424P\u01EA\u042FS\u0393\u0426V\u0429\u0416\u0423Z",
                "\u20B3\u0E3F\u20B5\u0110\u0246\u20A3\u20B2\u2C67\u0142J\u20AD\u2C60\u20A5"
                        + "\u20A6\u00D8\u20B1Q\u2C64\u20B4\u20AE\u0244V\u20A9\u04FE\u024E\u2C6B",
                "\u01DF\u026E\u0188\u0256\u025B\u0284\u0262\u0266\u0268\u029D\u04C4\u029F\u028D"
                        + "\u057C\u0585\u0584\u0566\u0280\u0586\u0236\u028A\u028B\u0561\u04FC\u028F\u0290",
                "\u1D00\u0299\u1D04\u1D05\u1D07\uA730\u0262\u029C\u026A\u1D0A\u1D0B\u029F\u1D0D"
                        + "\u0274\u1D0F\u1D18\u01EB\u0280\uA731\u1D1B\u1D1C\u1D20\u1D21x\u028F\u1D22",
                "\u023A\u0180\u023C\u0111\u0247f\u01E5\u0127\u0268\u0249\uA741\u0142m"
                        + "n\u00F8\u1D7D\uA757\u024Ds\u0167\u1D7Evwx\u024F\u01B6",
                "\u0105\u10EA\u0188\u0256\u025B\u0284\u0260\u0267\u0131\u029D\u0199\u0196\u0271"
                        + "\u014B\u01A1\u2118\u0566\u0F5E\u0282\u026C\u0173\u06F7\u1FF3\u04B3\u10E7\u0291",
                "\uAA96\u1947\u1974\u1994\uAAC0\u183B\u19C1\uAADD\uA838\uA839\u16D5\uAAB6\uAA91"
                        + "\uAA80\uAAAE\u03C1\uAA87\u1945\uD835\uDE34\uD835\uDCFD\uAA8A\uAA9C\u1B59\u194A\uAA97\u0240");
    }

    /** Each admin word written in each alphabet of the generators reads as the word. */
    @ParameterizedTest
    @MethodSource("fancyAlphabets")
    void readsTheAdminWordsInEachFancyAlphabet(String alphabet) {
        int[] letters = alphabet.codePoints().toArray();
        assertThat(letters).hasSize(26);
        for (String word : List.of("admin", "moderator", "root", "staff", "system")) {
            StringBuilder written = new StringBuilder();
            word.chars().forEach(c -> written.appendCodePoint(letters[c - 'a']));
            assertThat(DisplayNames.looksLikeAdmin(written.toString())).as(written.toString()).isTrue();
        }
    }

    @Nested
    class LookalikeTable {

        /** The table from Unicode's confusables has a couple of thousand entries (2084 from 18.0.0, on Java 25). */
        @Test
        void loadsWithAllItsEntries() {
            assertThat(DisplayNames.lookalikeCount()).isBetween(1500, 5000);
        }

        @Test
        void readsAsTheLetterOrDigitItGives() {
            assertThat(DisplayNames.plain("\uA4EE\uA4D3\uA4DF\uA4F2\uA4E0")).isEqualTo("admin");
            assertThat(DisplayNames.plain("\uAB87")).isEqualTo("m"); // a folded form, looked up as itself
            assertThat(DisplayNames.plain("\uD835\uDFCE")).isEqualTo("o"); // a mathematical zero, through NFKD
        }

        /** Every character in the table reads as a plain letter or digit when it is part of a name. */
        @Test
        void everyEntryReadsAsAPlainLetterOrDigit() {
            Map<Integer, Integer> table = DisplayNames.lookalikes(DisplayNames.LOOKALIKES_FILE);

            assertThat(table).allSatisfy((codePoint, letter) -> {
                assertThat(codePoint).isGreaterThan(0x7F);
                assertThat(Character.toString(letter)).matches("[a-z0-9]");
                assertThat(DisplayNames.plain(Character.toString(codePoint))).as("U+%04X", codePoint)
                        .matches("[a-z0-9]");
            });
        }

        /** The table is made with the JDK the app runs on, whose character names and case folding it holds. */
        @Test
        void isMadeWithTheJavaTheAppRunsOn() throws IOException {
            String pom = Files.readString(Path.of("pom.xml"));
            Matcher target = Pattern.compile("<java.version>(\\d+)</java.version>").matcher(pom);
            assertThat(target.find()).isTrue();
            try (InputStream in = DisplayNames.class.getResourceAsStream("/" + DisplayNames.LOOKALIKES_FILE)) {
                assertThat(in).isNotNull();
                String table = new String(in.readAllBytes(), StandardCharsets.US_ASCII);
                assertThat(table).contains("as Java " + target.group(1) + " has them");
            }
        }

        @Test
        void aMissingTableStopsTheStartup() {
            assertThatThrownBy(() -> DisplayNames.lookalikes("no-such-lookalikes.txt"))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("missing");
        }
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

    /**
     * What has no look of its own is left out of a name chosen now, so that it hides no word and makes no second name
     * that looks the same. The key of a stored name that has it stays as it was stored.
     */
    @ParameterizedTest
    @ValueSource(ints = {0xFFFC, 0xFFFE, 0x1FFFF, 0xFDD0, 0x13440, 0x13441, 0x13442, 0x1D159, 0x2D7F, 0x1107F, 0x16FE4,
            0x1BC9D})
    void leavesOutWhatHasNoLook(int unseen) {
        String nothing = Character.toString(unseen);
        assertThat(DisplayNames.checked("Ol" + nothing + "le", false)).isEqualTo("Olle");
        refused(() -> DisplayNames.checked("st" + nothing + "aff", false), HttpStatus.BAD_REQUEST, "only for admins");
        assertThat(DisplayNames.key("Ol" + nothing + "le")).isNotEqualTo("olle");
    }

    /** Two halves of a character with something between them that is left out do not become that character. */
    @Test
    void halvesAreNotJoinedByWhatIsLeftOut() {
        String blank = Character.toString(0x13441);
        String parted = "Ol" + blank.charAt(0) + Character.toString(0xFFFC) + blank.charAt(1) + "le";
        assertThat(DisplayNames.tidied(parted)).isEqualTo("Olle");
    }
}
