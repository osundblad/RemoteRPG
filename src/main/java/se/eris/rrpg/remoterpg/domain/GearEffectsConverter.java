package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import tools.jackson.databind.json.JsonMapper;

/** Keeps {@link GearEffects} in a text column as JSON. */
@Converter
public class GearEffectsConverter implements AttributeConverter<GearEffects, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Override
    public String convertToDatabaseColumn(GearEffects effects) {
        return JSON.writeValueAsString(effects == null ? GearEffects.NONE : effects);
    }

    @Override
    public GearEffects convertToEntityAttribute(String text) {
        return text == null || text.isBlank() ? GearEffects.NONE : JSON.readValue(text, GearEffects.class);
    }
}
