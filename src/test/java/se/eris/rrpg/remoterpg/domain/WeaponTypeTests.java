package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

class WeaponTypeTests {

    @ParameterizedTest
    @CsvSource({"melee, MELEE", "Thrown, THROWN", "' RANGED ', RANGED"})
    void aTypeIsReadByItsNameIgnoringCaseAndSpaces(String text, WeaponType type) {
        assertThat(WeaponType.of(text)).isEqualTo(type);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "missile", "siege"})
    void whatIsNoneOfThemIsNoType(String text) {
        assertThat(WeaponType.of(text)).isNull();
    }

    @ParameterizedTest
    @CsvSource({"MELEE, melee", "THROWN, thrown", "RANGED, ranged"})
    void aTypeIsWrittenInLowerCase(WeaponType type, String key) {
        assertThat(type.key()).isEqualTo(key);
        assertThat(JsonMapper.builder().build().writeValueAsString(type)).isEqualTo("\"" + key + "\"");
    }
}
