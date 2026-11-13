package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.SkillValue;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;

/** Keeps a sheet's {@link SkillValue}s in a text column as a JSON list, in order. */
@Converter
public class SkillValuesConverter implements AttributeConverter<List<SkillValue>, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final TypeReference<List<SkillValue>> LIST = new TypeReference<>() {
    };

    @Override
    public String convertToDatabaseColumn(List<SkillValue> skills) {
        return JSON.writeValueAsString(skills == null ? List.of() : skills);
    }

    @Override
    public List<SkillValue> convertToEntityAttribute(String text) {
        return text == null || text.isBlank() ? List.of() : List.copyOf(JSON.readValue(text, LIST));
    }
}
