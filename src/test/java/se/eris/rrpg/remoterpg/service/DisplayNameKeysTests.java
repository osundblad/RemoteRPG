package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * The display name keys stored in the database ({@link DisplayNames#key}, {@code app_user.display_name_key}) were
 * worked out with the Unicode data of the JDK production runs, so a JDK with another Unicode version can make other
 * keys of the same names without a change to the code. These tests make such an upgrade fail: production and the CI
 * run the JDK the keys were made with, and on that JDK the keys of letters whose case or compatibility form differs
 * between Unicode versions are pinned. After an upgrade, {@link DisplayNameKeyCheck} lists the users whose stored keys
 * no longer match at startup; work those keys out again, then move the pins to the new JDK.
 */
class DisplayNameKeysTests {

    /** The JDK the stored keys were made with: 25, with Unicode 16. */
    static final int KEYS_MADE_WITH_JDK = 25;

    private static final Pattern TEMURIN = Pattern.compile("eclipse-temurin:(\\d+)-");
    private static final Pattern CI_JAVA = Pattern.compile("java-version: \"(\\d+)\"");

    @Test
    void productionAndTheCiRunTheJdkTheKeysWereMadeWith() throws IOException {
        List<Integer> images = TEMURIN.matcher(Files.readString(Path.of("Dockerfile"))).results()
                .map(match -> Integer.parseInt(match.group(1))).toList();
        List<Integer> ci = CI_JAVA.matcher(Files.readString(Path.of(".github/workflows/ci.yml"))).results()
                .map(match -> Integer.parseInt(match.group(1))).toList();

        assertThat(images).as("the Dockerfile's JDK images").isNotEmpty().containsOnly(KEYS_MADE_WITH_JDK);
        assertThat(ci).as("the CI's JDKs").isNotEmpty().containsOnly(KEYS_MADE_WITH_JDK);
    }

    /**
     * Letters added in Unicode 16 (keyed by their small letter, or by their plain form) and in Unicode 17 (unassigned
     * in 16, so kept as they are), after an "A", which folds to "a" in every version. Only on the JDK the keys were
     * made with (the CI's, see above): another JDK on a development machine says nothing about the stored keys.
     */
    @ParameterizedTest(name = "U+{0} has the key a U+{1}")
    @CsvSource({
            // Unicode 16: Garay capital letter ca, Latin capital letter ramshorn, Cyrillic capital letter tje,
            // Latin capital letter lambda with stroke
            "10D50, 10D70",
            "A7CB, 0264",
            "1C89, 1C8A",
            "A7DC, 019B",
            // Unicode 17: Beria Erfe capital letter, Latin capital letters pharyngeal voiced fricative and double
            // thorn, modifier letter capital s
            "16EA0, 16EA0",
            "A7CE, A7CE",
            "A7D2, A7D2",
            "A7F1, A7F1"})
    void theKeysOfLettersThatDifferBetweenUnicodeVersionsAreThoseTheStoredKeysWereMadeWith(String letter,
                                                                                            String key) {
        assumeTrue(Runtime.version().feature() == KEYS_MADE_WITH_JDK,
                "the stored keys were made with JDK " + KEYS_MADE_WITH_JDK + ", this is " + Runtime.version());

        assertThat(DisplayNames.key("A" + Character.toString(Integer.parseInt(letter, 16))))
                .isEqualTo("a" + Character.toString(Integer.parseInt(key, 16)));
    }
}
