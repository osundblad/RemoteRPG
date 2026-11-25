package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import tools.jackson.databind.json.JsonMapper;

/** Keeps a {@link Light} in a text column as JSON; null (no light) stays null. */
@Converter
public class LightConverter implements AttributeConverter<Light, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Override
    public String convertToDatabaseColumn(Light light) {
        return light == null ? null : JSON.writeValueAsString(light);
    }

    @Override
    public Light convertToEntityAttribute(String text) {
        return text == null || text.isBlank() ? null : JSON.readValue(text, Light.class);
    }
}
