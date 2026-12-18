package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.NonNull;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

/**
 * What a sheet keeps as JSON in one column ({@code character_sheet.data}): everything that needs no index or foreign
 * key. What is missing (null) is empty, so none is ever null.
 *
 * @param fields the values of the campaign's attributes ({@link SheetField}) by key ({@code ras: Alv}); one without a value is
 *               not in it
 * @param skills the skills in the sheet's order
 * @param gear        the gear and weapons in the sheet's order
 * @param description Markdown about the character, shown on all its tokens to everybody who sees one ("" for none)
 * @param resources   how much of the campaign's resources ({@link Resource}) it has, by the resource's id; one it has
 *                    as it started, without a maximum of its own, is not in it
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SheetData(Map<String, String> fields, List<SkillValue> skills, List<SheetGear> gear,
                        String description, Map<UUID, ResourceValue> resources) {

    public static final SheetData EMPTY = new SheetData(null, null, null, null, null);

    public SheetData {
        fields = fields == null ? Map.of() : Collections.unmodifiableMap(new TreeMap<>(fields));
        skills = skills == null ? List.of() : List.copyOf(skills);
        gear = gear == null ? List.of() : List.copyOf(gear);
        description = description == null ? "" : description;
        resources = resources == null ? Map.of() : Map.copyOf(resources);
    }

    /** Without resources. */
    public SheetData(Map<String, String> fields, List<SkillValue> skills, List<SheetGear> gear, String description) {
        this(fields, skills, gear, description, null);
    }

    /** Without a description or resources. */
    public SheetData(Map<String, String> fields, List<SkillValue> skills, List<SheetGear> gear) {
        this(fields, skills, gear, null, null);
    }

    /** With these field values, the rest as it is. */
    public @NonNull SheetData withFields(Map<String, String> fields) {
        return new SheetData(fields, skills, gear, description, resources);
    }

    /** With these skills, the rest as it is. */
    public @NonNull SheetData withSkills(List<SkillValue> skills) {
        return new SheetData(fields, skills, gear, description, resources);
    }

    /** With this gear and these weapons, in order, the rest as it is. */
    public @NonNull SheetData withGear(List<SheetGear> gear) {
        return new SheetData(fields, skills, gear, description, resources);
    }

    /** With this description, the rest as it is. */
    public @NonNull SheetData withDescription(String description) {
        return new SheetData(fields, skills, gear, description, resources);
    }

    /** With these resource values, the rest as it is. */
    public @NonNull SheetData withResources(Map<UUID, ResourceValue> resources) {
        return new SheetData(fields, skills, gear, description, resources);
    }

    /** Whether it holds nothing (not named as a getter, which the JSON would take for a property). */
    public boolean holdsNothing() {
        return fields.isEmpty() && skills.isEmpty() && gear.isEmpty() && description.isEmpty() && resources.isEmpty();
    }
}
