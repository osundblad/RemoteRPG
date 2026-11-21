package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.Map;
import java.util.TreeMap;

/**
 * What a sheet keeps as JSON in one column ({@code character_sheet.data}): everything that needs no index or foreign
 * key. For now the values of the campaign's {@link SheetField}s by key ({@code ras: Alv}); the skills are to follow.
 * What is missing (null) is empty, so none is ever null.
 *
 * @param fields the sheet's field values by the field's key; a field without a value is not in it
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SheetData(Map<String, String> fields) {

    public static final SheetData EMPTY = new SheetData(null);

    public SheetData {
        fields = fields == null ? Map.of() : java.util.Collections.unmodifiableMap(new TreeMap<>(fields));
    }

    /** Whether it holds nothing (not named as a getter, which the JSON would take for a property). */
    public boolean holdsNothing() {
        return fields.isEmpty();
    }
}
