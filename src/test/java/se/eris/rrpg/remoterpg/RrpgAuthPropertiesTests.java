package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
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

    @Test
    void rejectsUnknownOrMissingEmails() {
        var props = new RrpgAuthProperties(true, List.of("olle@eris.se"));
        assertThat(props.isSuperadmin("someone@else.com")).isFalse();
        assertThat(props.isSuperadmin("")).isFalse();
        assertThat(props.isSuperadmin(null)).isFalse();
    }

    @Test
    void handlesNoSuperadmins() {
        var props = new RrpgAuthProperties(true, null);
        assertThat(props.superadmins()).isEmpty();
        assertThat(props.isSuperadmin("olle@eris.se")).isFalse();
    }
}
