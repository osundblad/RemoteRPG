package se.eris.rrpg.remoterpg.service;

import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.generator.engine.EvaluatableString;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The campaign's sheet fields (see {@link SheetField}): checking the GM's list, and which of a sheet's values it
 * keeps. A value is kept under its field's key, and a choice as the campaign writes it, both matched without regard to
 * case; anything else (an unknown field, a value that is not one of the choices, too long) is left out, as an unknown
 * stat is.
 */
public final class SheetFields {

    public static final int MAX_FIELDS = 10;
    public static final int MAX_KEY = 20;
    public static final int MAX_LABEL = 40;
    public static final int MAX_CHOICES = 30;
    /** How long a value, and so a choice, can be. */
    public static final int MAX_VALUE = 40;

    private SheetFields() {
    }

    /**
     * The fields as stored: keys, labels and choices trimmed, an empty label left out.
     *
     * @param abbreviations the campaign's stat abbreviations, which a key may not be (formulas read both alike)
     * @throws IllegalArgumentException with what is wrong
     */
    public static List<SheetField> checked(List<SheetField> fields, Set<String> abbreviations) {
        if (fields.size() > MAX_FIELDS) {
            throw new IllegalArgumentException("A campaign can have at most " + MAX_FIELDS + " sheet fields");
        }
        Set<String> stats = new HashSet<>();
        abbreviations.forEach(a -> stats.add(a.strip().toLowerCase(Locale.ROOT)));
        Set<String> keys = new HashSet<>();
        List<SheetField> checked = new ArrayList<>();
        for (SheetField field : fields) {
            String key = field == null || field.key() == null ? "" : field.key().strip();
            if (!key.matches(EvaluatableString.VARIABLE_NAME) || key.length() > MAX_KEY) {
                throw new IllegalArgumentException(("A sheet field's key is a letter, then letters, digits and _, at"
                        + " most %d characters, not '%s'").formatted(MAX_KEY, key));
            }
            String lower = key.toLowerCase(Locale.ROOT);
            if (!keys.add(lower)) {
                throw new IllegalArgumentException("There are two sheet fields called " + key);
            }
            if (stats.contains(lower)) {
                throw new IllegalArgumentException("The sheet field %s has the name of a stat".formatted(key));
            }
            String label = field.label() == null || field.label().isBlank() ? null : field.label().strip();
            if (label != null && label.length() > MAX_LABEL) {
                throw new IllegalArgumentException("%s: a label can be at most %d characters".formatted(key, MAX_LABEL));
            }
            if (field.choices().size() > MAX_CHOICES) {
                throw new IllegalArgumentException("%s: at most %d choices".formatted(key, MAX_CHOICES));
            }
            Set<String> seen = new HashSet<>();
            List<String> choices = new ArrayList<>();
            for (String choice : field.choices()) {
                String c = choice == null ? "" : choice.strip();
                if (c.isEmpty() || c.length() > MAX_VALUE) {
                    throw new IllegalArgumentException(
                            "%s: a choice is 1 to %d characters".formatted(key, MAX_VALUE));
                }
                if (!seen.add(c.toLowerCase(Locale.ROOT))) {
                    throw new IllegalArgumentException("%s: %s is a choice twice".formatted(key, c));
                }
                choices.add(c);
            }
            checked.add(new SheetField(key, label, choices));
        }
        return List.copyOf(checked);
    }

    /** The keys of the fields, which formulas read beside the stats. */
    public static Set<String> keys(List<SheetField> fields) {
        Set<String> keys = new HashSet<>();
        fields.forEach(f -> keys.add(f.key()));
        return keys;
    }

    /**
     * The values a sheet keeps of {@code values}: by the campaign's field (its key), trimmed, at most
     * {@link #MAX_VALUE} characters, and one of the field's choices when it has any (as the campaign writes it); the
     * rest, and empty values, are left out.
     */
    public static Map<String, String> kept(Map<String, String> values, List<SheetField> fields) {
        Map<String, String> kept = new LinkedHashMap<>();
        if (values == null) {
            return kept;
        }
        for (Map.Entry<String, String> entry : values.entrySet()) {
            if (entry.getKey() == null || entry.getValue() == null) {
                continue;
            }
            String value = entry.getValue().strip();
            SheetField field = fields.stream()
                    .filter(f -> f.key().equalsIgnoreCase(entry.getKey().strip()))
                    .findFirst().orElse(null);
            if (field == null || value.isEmpty() || value.length() > MAX_VALUE || kept.containsKey(field.key())) {
                continue;
            }
            if (field.choices().isEmpty()) {
                kept.put(field.key(), value);
            } else {
                field.choices().stream().filter(c -> c.equalsIgnoreCase(value)).findFirst()
                        .ifPresent(choice -> kept.put(field.key(), choice));
            }
        }
        return kept;
    }
}
