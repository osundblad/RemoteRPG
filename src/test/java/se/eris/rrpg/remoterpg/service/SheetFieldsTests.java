package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import se.eris.rrpg.remoterpg.domain.SheetField;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

/**
 * The campaign's attributes as the GM gives them, checked and stored trimmed, and which of a sheet's values they keep.
 * (These are checked as part of the rules, which give the problem as a 400 with its message.)
 */
class SheetFieldsTests {

    private static final String NOT_A_KEY =
            "An attribute's key is a letter, then letters, digits and _, at most 20 characters, not '";

    private static SheetField text(String key, String... choices) {
        return new SheetField(key, null, List.of(choices));
    }

    private static List<SheetField> fields(int count) {
        return IntStream.range(0, count).mapToObj(i -> text("a" + i)).toList();
    }

    private static List<SheetField> withNull() {
        List<SheetField> fields = new ArrayList<>();
        fields.add(null);
        return fields;
    }

    static Stream<Arguments> refused() {
        String longChoice = "c".repeat(SheetFields.MAX_VALUE + 1);
        return Stream.of(
                argumentSet("too many attributes", fields(SheetFields.MAX_FIELDS + 1),
                        "A campaign can have at most 30 attributes"),
                argumentSet("no attribute", withNull(), NOT_A_KEY + "'"),
                argumentSet("no key", List.of(text(null)), NOT_A_KEY + "'"),
                argumentSet("a key that is no name", List.of(text("1ras")), NOT_A_KEY + "1ras'"),
                argumentSet("a key too long", List.of(text("r".repeat(SheetFields.MAX_KEY + 1))),
                        NOT_A_KEY + "r".repeat(SheetFields.MAX_KEY + 1) + "'"),
                argumentSet("a key twice", List.of(text("ras"), text(" RAS ")), "There are two attributes called RAS"),
                argumentSet("the key of a stat", List.of(text("sty")), "The attribute sty has the name of a stat"),
                argumentSet("a label too long", List.of(new SheetField("ras", "l".repeat(SheetFields.MAX_LABEL + 1),
                        List.of())), "ras: a label can be at most 40 characters"),
                argumentSet("too many choices", List.of(new SheetField("ras", null,
                        IntStream.range(0, SheetFields.MAX_CHOICES + 1).mapToObj(i -> "c" + i).toList())),
                        "ras: at most 30 choices"),
                argumentSet("an empty choice", List.of(text("ras", "Alv", "  ")),
                        "ras: a choice is 1 to 40 characters"),
                argumentSet("a choice too long", List.of(text("ras", longChoice)),
                        "ras: a choice is 1 to 40 characters"),
                argumentSet("a choice that is no number", List.of(new SheetField("syn", null, List.of("1", "two"),
                        SheetField.Type.NUMBER)), "syn: the choice two is not a number"),
                argumentSet("a choice twice", List.of(text("ras", "Alv", "ALV")), "ras: ALV is a choice twice"),
                argumentSet("a number twice", List.of(new SheetField("syn", null, List.of("2", "+2"),
                        SheetField.Type.NUMBER)), "syn: +2 is a choice twice"));
    }

    @ParameterizedTest
    @MethodSource
    void refused(List<SheetField> fields, String message) {
        assertThatThrownBy(() -> SheetFields.checked(fields, Set.of(" STY ")))
                .isInstanceOf(IllegalArgumentException.class).hasMessage(message);
    }

    @Test
    void theFieldsAreStoredTrimmed_anEmptyLabelLeftOut() {
        List<SheetField> given = new ArrayList<>(fields(SheetFields.MAX_FIELDS - 3));
        given.add(new SheetField(" ras ", " Race ", List.of(" Alv ", "c".repeat(SheetFields.MAX_VALUE))));
        given.add(new SheetField("hand", "  ", List.of()));
        given.add(new SheetField("syn", "l".repeat(SheetFields.MAX_LABEL), List.of("2", "3"), SheetField.Type.NUMBER));

        List<SheetField> checked = SheetFields.checked(given, Set.of("STY"));

        assertThat(checked.subList(SheetFields.MAX_FIELDS - 3, SheetFields.MAX_FIELDS)).containsExactly(
                new SheetField("ras", "Race", List.of("Alv", "c".repeat(SheetFields.MAX_VALUE)), SheetField.Type.TEXT),
                new SheetField("hand", null, List.of(), SheetField.Type.TEXT),
                new SheetField("syn", "l".repeat(SheetFields.MAX_LABEL), List.of("2", "3"), SheetField.Type.NUMBER));
        assertThat(SheetFields.keys(checked)).contains("ras", "hand", "syn");
    }

    /**
     * A sheet keeps a value by its attribute's key (matched ignoring case), trimmed, a choice as the campaign writes
     * it, a number when the attribute holds those; the first of a key given twice. A null key or value, an empty or
     * too long value, one that is no choice or no number, and one of no attribute are left out.
     */
    @Test
    void whatASheetKeeps() {
        List<SheetField> fields = List.of(text("ras", "Alv", "Dvärg"), text("hand"), text("namn"),
                new SheetField("syn", null, List.of(), SheetField.Type.NUMBER),
                new SheetField("tur", null, List.of(), SheetField.Type.NUMBER), text("tom"), text("lång"));
        Map<String, String> values = new LinkedHashMap<>();
        values.put(null, "x");
        values.put("namn", null);
        values.put(" RAS ", " alv ");
        values.put("ras", "Dvärg");
        values.put("HAND", " vänster ");
        values.put("syn", "+2");
        values.put("tur", "mycket");
        values.put("tom", "   ");
        values.put("lång", "v".repeat(SheetFields.MAX_VALUE + 1));
        values.put("okänd", "x");

        assertThat(SheetFields.kept(values, fields)).containsExactly(Map.entry("ras", "Alv"),
                Map.entry("hand", "vänster"), Map.entry("syn", "+2"));
        assertThat(SheetFields.kept(Map.of("ras", "Människa"), fields)).isEmpty();
        assertThat(SheetFields.kept(Map.of("lång", "v".repeat(SheetFields.MAX_VALUE)), fields))
                .containsExactly(Map.entry("lång", "v".repeat(SheetFields.MAX_VALUE)));
        assertThat(SheetFields.kept(null, fields)).isEmpty();
    }
}
