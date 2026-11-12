package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.GearDto;
import tools.jackson.databind.json.JsonMapper;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class WeaponStatsConverterTests {

    private final WeaponStatsConverter converter = new WeaponStatsConverter();

    @Test
    void weaponsAreKeptAsJsonWithoutTheirEmptyValuesAndGearThatIsNoWeaponAsNull() {
        WeaponStats sword = new WeaponStats(" 1T8 ", "", 12, 7);
        String json = converter.convertToDatabaseColumn(sword);
        assertThat(json).isEqualTo("{\"damage\":\"1T8\",\"durabilityMax\":12,\"durability\":7}");
        assertThat(converter.convertToEntityAttribute(json)).isEqualTo(new WeaponStats("1T8", null, 12, 7));
        assertThat(converter.convertToDatabaseColumn(null)).isNull();
        assertThat(converter.convertToEntityAttribute(null)).isNull();
    }

    @Test
    void valuesItDoesNotKnowAreIgnored() {
        assertThat(converter.convertToEntityAttribute("{\"skill\": \"Svärd\", \"range\": 50}"))
                .isEqualTo(new WeaponStats(null, "Svärd", null, null));
    }

    @Test
    void gearIsSentWithItsWeaponValuesFlat() {
        String json = JsonMapper.builder().build().writeValueAsString(new GearDto(UUID.randomUUID(), "Axe", true,
                null, null, null, true, "2D6", 3, 20, "Axes"));
        assertThat(json).contains("\"damage\":\"2D6\"", "\"durability\":3", "\"durabilityMax\":20",
                "\"skill\":\"Axes\"").doesNotContain("weaponStats", "\"effects\"");
    }
}
