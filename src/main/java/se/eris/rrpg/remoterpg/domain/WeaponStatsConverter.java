package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import tools.jackson.databind.json.JsonMapper;

/** Keeps {@link WeaponStats} in a text column as JSON; null (not a weapon) stays null. */
@Converter
public class WeaponStatsConverter implements AttributeConverter<WeaponStats, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Override
    public String convertToDatabaseColumn(WeaponStats weapon) {
        return weapon == null ? null : JSON.writeValueAsString(weapon);
    }

    @Override
    public WeaponStats convertToEntityAttribute(String text) {
        return text == null || text.isBlank() ? null : JSON.readValue(text, WeaponStats.class);
    }
}
