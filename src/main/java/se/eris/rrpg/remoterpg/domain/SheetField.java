package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.List;
import java.util.regex.Pattern;

/**
 * An attribute of the campaign's sheets, such as a race (files and the pages call it an attribute, the JSON a field):
 * each sheet can have a value for it, which its formulas read by the key ({@code $ras}), as text or as a number by its
 * {@code type}. With {@code choices} a value is one of them; without, any short text or any number.
 *
 * @param key     what formulas read it as: a variable name, unique in the campaign without regard to case
 * @param label   what sheets call it (null: the key)
 * @param choices the values it can have, in the order offered (empty: any)
 * @param type    what its values are (missing: text)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SheetField(String key, String label, List<String> choices, Type type) {

    /** What an attribute's values are. */
    public enum Type {
        TEXT,
        /** Kept and shown as written ({@code +2}), and a number to formulas. */
        NUMBER
    }

    private static final Pattern NUMBER = Pattern.compile("[+-]?[0-9]+(\\.[0-9]+)?");

    public SheetField {
        choices = choices == null ? List.of() : List.copyOf(choices);
        type = type == null ? Type.TEXT : type;
    }

    /** One whose values are text. */
    public SheetField(String key, String label, List<String> choices) {
        this(key, label, choices, Type.TEXT);
    }

    /** What sheets call it: its label, or its key without one. */
    public String shownLabel() {
        return label == null || label.isBlank() ? key : label;
    }

    /** Whether its values are numbers (not named as a getter, which the JSON would take for a property). */
    public boolean holdsNumbers() {
        return type == Type.NUMBER;
    }

    /** Whether the text is a number as an attribute can have it: {@code 2}, {@code +2}, {@code -1.5}. */
    public static boolean isNumber(String text) {
        return text != null && NUMBER.matcher(text).matches();
    }

    /** Whether two of its values are the same: numbers by value ({@code 2} and {@code +2}), text ignoring case. */
    public boolean sameValue(String a, String b) {
        return holdsNumbers() && isNumber(a) && isNumber(b)
                ? Double.parseDouble(a) == Double.parseDouble(b)
                : a.equalsIgnoreCase(b);
    }
}
