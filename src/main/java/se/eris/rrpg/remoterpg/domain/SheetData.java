package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * What a sheet keeps as JSON in one column ({@code character_sheet.data}): everything that needs no index or foreign
 * key. What is missing (null) is empty, so none is ever null.
 *
 * @param fields the values of the campaign's {@link SheetField}s by key ({@code ras: Alv}); a field without a value is
 *               not in it
 * @param skills the skills in the sheet's order
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SheetData(Map<String, String> fields, List<SkillValue> skills) {

    public static final SheetData EMPTY = new SheetData(null, null);

    public SheetData {
        fields = fields == null ? Map.of() : Collections.unmodifiableMap(new TreeMap<>(fields));
        skills = skills == null ? List.of() : List.copyOf(skills);
    }

    /** With these field values, the skills as they are. */
    public SheetData withFields(Map<String, String> fields) {
        return new SheetData(fields, skills);
    }

    /** With these skills, the field values as they are. */
    public SheetData withSkills(List<SkillValue> skills) {
        return new SheetData(fields, skills);
    }

    /** Whether it holds nothing (not named as a getter, which the JSON would take for a property). */
    public boolean holdsNothing() {
        return fields.isEmpty() && skills.isEmpty();
    }
}
