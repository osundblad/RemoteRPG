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
 * @param fields the values of the campaign's attributes ({@link SheetField}) by key ({@code ras: Alv}); one without a value is
 *               not in it
 * @param skills the skills in the sheet's order
 * @param gear        the gear and weapons in the sheet's order
 * @param description Markdown about the character, shown on all its tokens to everybody who sees one ("" for none)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SheetData(Map<String, String> fields, List<SkillValue> skills, List<SheetGear> gear,
                        String description) {

    public static final SheetData EMPTY = new SheetData(null, null, null, null);

    public SheetData {
        fields = fields == null ? Map.of() : Collections.unmodifiableMap(new TreeMap<>(fields));
        skills = skills == null ? List.of() : List.copyOf(skills);
        gear = gear == null ? List.of() : List.copyOf(gear);
        description = description == null ? "" : description;
    }

    /** Without a description. */
    public SheetData(Map<String, String> fields, List<SkillValue> skills, List<SheetGear> gear) {
        this(fields, skills, gear, null);
    }

    /** With these field values, the rest as it is. */
    public SheetData withFields(Map<String, String> fields) {
        return new SheetData(fields, skills, gear, description);
    }

    /** With these skills, the rest as it is. */
    public SheetData withSkills(List<SkillValue> skills) {
        return new SheetData(fields, skills, gear, description);
    }

    /** With this gear and these weapons, in order, the rest as it is. */
    public SheetData withGear(List<SheetGear> gear) {
        return new SheetData(fields, skills, gear, description);
    }

    /** With this description, the rest as it is. */
    public SheetData withDescription(String description) {
        return new SheetData(fields, skills, gear, description);
    }

    /** Whether it holds nothing (not named as a getter, which the JSON would take for a property). */
    public boolean holdsNothing() {
        return fields.isEmpty() && skills.isEmpty() && gear.isEmpty() && description.isEmpty();
    }
}
