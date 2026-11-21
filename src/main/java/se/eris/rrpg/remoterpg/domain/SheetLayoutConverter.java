package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.AttributeConverter;
import jakarta.persistence.Converter;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import tools.jackson.databind.json.JsonMapper;

/** Keeps a sheet layout in a text column as JSON; null stays null (the default layout, or the full sheet's). */
@Converter
public class SheetLayoutConverter implements AttributeConverter<SheetLayoutNode, String> {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Override
    public String convertToDatabaseColumn(SheetLayoutNode layout) {
        return layout == null ? null : JSON.writeValueAsString(layout);
    }

    @Override
    public SheetLayoutNode convertToEntityAttribute(String text) {
        return text == null || text.isBlank() ? null : JSON.readValue(text, SheetLayoutNode.class);
    }
}
