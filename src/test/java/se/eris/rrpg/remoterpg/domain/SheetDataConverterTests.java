package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class SheetDataConverterTests {

    private final SheetDataConverter converter = new SheetDataConverter();

    @Test
    void theSkillsAreKeptInTheirOrder_besideTheFieldValues() {
        SheetData data = new SheetData(Map.of("ras", "Alv"),
                List.of(new SkillValue("Smyga", 14, 2, 1), new SkillValue("Lyssna", 13, 0, 0)));
        String json = converter.convertToDatabaseColumn(data);

        assertThat(json).contains("\"skills\":[{\"name\":\"Smyga\",\"value\":14,\"experience\":2,\"heldExperience\":1}");
        assertThat(converter.convertToEntityAttribute(json)).isEqualTo(data);
    }

    @Test
    void nothingIsStoredAsNull_andNullIsNothing() {
        assertThat(converter.convertToDatabaseColumn(SheetData.EMPTY)).isNull();
        assertThat(converter.convertToDatabaseColumn(new SheetData(Map.of(), List.of()))).isNull();
        assertThat(converter.convertToEntityAttribute(null)).isEqualTo(SheetData.EMPTY);
        assertThat(converter.convertToEntityAttribute(" ")).isEqualTo(SheetData.EMPTY);
    }

    @Test
    void valuesItDoesNotKnowAreIgnoredAndMissingNumbersAreZero() {
        assertThat(converter.convertToEntityAttribute(
                "{\"skills\": [{\"name\": \"Smyga\", \"value\": 14, \"base\": \"SMI\"}], \"later\": 1}").skills())
                .containsExactly(new SkillValue("Smyga", 14, 0, 0));
    }

    @Test
    void changingTheSkillsKeepsTheFields_andTheOtherWayAround() {
        SheetData data = new SheetData(Map.of("ras", "Alv"), List.of(new SkillValue("Smyga", 14, 0, 0)));

        assertThat(data.withSkills(List.of()).fields()).isEqualTo(Map.of("ras", "Alv"));
        assertThat(data.withFields(Map.of()).skills()).containsExactly(new SkillValue("Smyga", 14, 0, 0));
        assertThat(data.withSkills(List.of()).withFields(null).holdsNothing()).isTrue();
    }
}
