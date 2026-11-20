package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DisplayNamesTests {

    @Test
    void trimsLeadingAndTrailingWhitespace_keepingTheInside() {
        assertThat(DisplayNames.clean("  Olle  Sundblad \t")).isEqualTo("Olle  Sundblad");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "   "})
    void refusesAnEmptyName(String name) {
        assertThatThrownBy(() -> DisplayNames.clean(name)).isInstanceOf(ResponseStatusException.class);
    }

    @Test
    void refusesALongName() {
        assertThat(DisplayNames.clean("x".repeat(DisplayNames.MAX_LENGTH))).hasSize(DisplayNames.MAX_LENGTH);
        assertThatThrownBy(() -> DisplayNames.clean("x".repeat(DisplayNames.MAX_LENGTH + 1)))
                .isInstanceOf(ResponseStatusException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"Admin", "admin", "Site Administrator", "SuperAdmin", "TheAdminBob", "Moderator",
            "Staff", "the staff", "root", "System", "Admín", "4dmin", "@dm1n", "a d m i n", "a.d.m.i.n", "ADM!N",
            "m0derat0r", "5taff", "r00t", "5y5tem", "Äd­mín",
            // Cyrillic and Greek lookalikes: А (Cyrillic), Α (Greek), і, о, е, а, ѕ, у
            "\u0410dmin", "\u0391dmin", "Adm\u0456n", "M\u043Ed\u0435r\u0430t\u043Er", "\u0455taff",
            "r\u043E\u043Et", "\u0455\u0443\u0455t\u0435m", "\u0410\u0501\u043C\u0456\u043D"})
    void seesAdminsInDisguise(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"Olle", "Staffan", "Grootbeard", "Ecosystem Druid", "Rootsy", "Mina", "Damien", "Dana",
            "Åsa", "Gandalf the Grey", "GM Bob", "Дмитрий", "Αλέξανδρος", "Мария"})
    void letsOrdinaryNamesBe(String name) {
        assertThat(DisplayNames.looksLikeAdmin(name)).as(name).isFalse();
    }

    @Test
    void keepsAdminNamesForAdmins() {
        assertThat(DisplayNames.checked(" Admin Olle ", true)).isEqualTo("Admin Olle");
        assertThatThrownBy(() -> DisplayNames.checked("Admin Olle", false))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("only for admins");
        assertThat(DisplayNames.checked("Olle", false)).isEqualTo("Olle");
    }
}
