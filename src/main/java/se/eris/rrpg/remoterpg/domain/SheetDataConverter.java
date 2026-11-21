package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import tools.jackson.databind.json.JsonMapper;

/** Keeps {@link SheetData} in a text column as JSON; null (as for sheets saved before it) is empty, and empty is null. */
@Converter
public class SheetDataConverter implements AttributeConverter<SheetData, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Override
    public String convertToDatabaseColumn(SheetData data) {
        return data == null || data.holdsNothing() ? null : JSON.writeValueAsString(data);
    }

    @Override
    public SheetData convertToEntityAttribute(String text) {
        return text == null || text.isBlank() ? SheetData.EMPTY : JSON.readValue(text, SheetData.class);
    }
}
