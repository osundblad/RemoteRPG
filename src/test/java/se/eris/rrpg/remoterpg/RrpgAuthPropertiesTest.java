package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class RrpgAuthPropertiesTest {

    @Test
    void matchesAllowlistedEmailsCaseInsensitivelyAndTrimmed() {
        var props = new RrpgAuthProperties(true, List.of("Olle@eris.se", " gm@example.com "));
        assertThat(props.allows("olle@eris.se")).isTrue();
        assertThat(props.allows("  OLLE@ERIS.SE ")).isTrue();
        assertThat(props.allows("gm@example.com")).isTrue();
    }

    @Test
    void rejectsUnknownOrMissingEmails() {
        var props = new RrpgAuthProperties(true, List.of("olle@eris.se"));
        assertThat(props.allows("someone@else.com")).isFalse();
        assertThat(props.allows("")).isFalse();
        assertThat(props.allows(null)).isFalse();
    }

    @Test
    void handlesAnAbsentAllowlist() {
        var props = new RrpgAuthProperties(true, null);
        assertThat(props.gmAllowlist()).isEmpty();
        assertThat(props.allows("olle@eris.se")).isFalse();
    }
}
