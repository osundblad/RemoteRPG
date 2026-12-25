package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class RrpgAuthPropertiesTests {

    @Test
    void matchesSuperadminEmailsCaseInsensitivelyAndTrimmed() {
        var props = new RrpgAuthProperties(true, List.of("Olle@eris.se", " gm@example.com "));
        assertThat(props.isSuperadmin("olle@eris.se")).isTrue();
        assertThat(props.isSuperadmin("  OLLE@ERIS.SE ")).isTrue();
        assertThat(props.isSuperadmin("gm@example.com")).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"m\u0131ke@example.com", "m\u0130ke@example.com", "mike@example\u017f.com",
            "mi\u212ae@example.com"})
    void anAddressWithOtherLettersIsAnother(String email) {
        var props = new RrpgAuthProperties(true, List.of("mike@examples.com", "mike@example.com"));

        assertThat(props.isSuperadmin(email)).isFalse();
        assertThat(props.isFirstSuperadmin(email)).isFalse();
        assertThat(props.isSuperadmin("MIKE@example.com")).isTrue();
    }

    @Test
    void rejectsUnknownOrMissingEmails() {
        var props = new RrpgAuthProperties(true, List.of("olle@eris.se"));
        assertThat(props.isSuperadmin("someone@else.com")).isFalse();
        assertThat(props.isSuperadmin("")).isFalse();
        assertThat(props.isSuperadmin(null)).isFalse();
    }

    /** A comma at the end of the setting makes an empty one. */
    @Test
    void leavesEmptyEntriesOut() {
        var props = new RrpgAuthProperties(true, List.of("", "olle@eris.se", " "));
        assertThat(props.superadmins()).containsExactly("olle@eris.se");
        assertThat(props.isSuperadmin("")).isFalse();
        assertThat(props.isFirstSuperadmin("olle@eris.se")).isTrue();
    }

    /** Not blank, but with nothing left once it is trimmed. */
    @Test
    void leavesAnEntryOfAControlCharacterOut() {
        var props = new RrpgAuthProperties(true, List.of(String.valueOf((char) 1), "olle@eris.se"));
        assertThat(props.superadmins()).containsExactly("olle@eris.se");
        assertThat(props.isSuperadmin("")).isFalse();
    }

    @Test
    void handlesNoSuperadmins() {
        var props = new RrpgAuthProperties(true, null);
        assertThat(props.superadmins()).isEmpty();
        assertThat(props.isSuperadmin("olle@eris.se")).isFalse();
    }
}
