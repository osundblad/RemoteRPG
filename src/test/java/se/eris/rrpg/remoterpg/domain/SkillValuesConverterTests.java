package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.SkillValue;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class SkillValuesConverterTests {

    private final SkillValuesConverter converter = new SkillValuesConverter();

    @Test
    void skillsAreKeptAsAJsonListInTheirOrder() {
        List<SkillValue> skills = List.of(new SkillValue("Smyga", 14, 2, 1), new SkillValue("Lyssna", 13, 0, 0));
        String json = converter.convertToDatabaseColumn(skills);
        assertThat(json).startsWith("[{\"name\":\"Smyga\",\"value\":14,\"experience\":2,\"heldExperience\":1}");
        assertThat(converter.convertToEntityAttribute(json)).isEqualTo(skills);
        assertThat(converter.convertToEntityAttribute(null)).isEmpty();
    }

    @Test
    void valuesItDoesNotKnowAreIgnoredAndMissingNumbersAreZero() {
        assertThat(converter.convertToEntityAttribute("[{\"name\": \"Smyga\", \"value\": 14, \"base\": \"SMI\"}]"))
                .containsExactly(new SkillValue("Smyga", 14, 0, 0));
    }
}
