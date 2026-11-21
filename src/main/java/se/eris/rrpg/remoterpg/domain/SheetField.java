package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.List;

/**
 * A field of the campaign's sheets, such as a race: each sheet can have a value for it, which its formulas read by the
 * key as text ({@code $ras}). With {@code choices} a value is one of them; without, any short text.
 *
 * @param key     what formulas read it as: a variable name, unique in the campaign without regard to case
 * @param label   what sheets call it (null: the key)
 * @param choices the values it can have, in the order offered (empty: any text)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SheetField(String key, String label, List<String> choices) {

    public SheetField {
        choices = choices == null ? List.of() : List.copyOf(choices);
    }

    /** What sheets call it: its label, or its key without one. */
    public String shownLabel() {
        return label == null || label.isBlank() ? key : label;
    }
}
