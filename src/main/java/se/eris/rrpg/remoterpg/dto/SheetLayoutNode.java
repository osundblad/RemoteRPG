package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;
import org.jspecify.annotations.NonNull;

import java.util.List;

/**
 * A component of how a campaign's character sheets are laid out, as in a simple UI designer (Android's LinearLayout):
 * a {@code box} of components in a row or a column, a {@code part} of the sheet, a {@code text} (heading, label or
 * note), a {@code spacer} or a {@code divider}. The layout itself is a box. Every component has an {@code id}, unique
 * in the layout.
 *
 * <p>Any component: {@code width} is {@code fill} (missing: the room it is given), {@code content} or {@code fixed}
 * pixels; {@code weight} is its share of a row's free room when it fills; {@code minWidth} is how narrow it gets in a
 * row before the row wraps; {@code height} is {@code content} (missing), {@code fill} (as tall as its row) or
 * {@code fixed} pixels, scrolling inside.
 *
 * <p>A box: {@code orientation} row or column, its {@code children}, a {@code name} the designer's outline calls it by
 * (not shown on the sheet), a {@code title}, a {@code frame} (none, line or
 * filled), the {@code gap} between its children (none, small, normal, large), how they {@code align} across its
 * direction (start, center, end, stretch), and whether a row may {@code wrap} (missing: it may).
 *
 * <p>A part: {@code part} is {@code description}, {@code stats}, {@code skills} (the skills outside the groups placed on
 * their own), {@code skills:<group name>}, {@code hp}, {@code gear}, {@code weapons}, {@code stat:<abbreviation>},
 * {@code value:<derived value>}, {@code hp:total} or {@code hp:<hit location>}. A part placed on its own is no longer
 * shown in its section. {@code columns} is how many items go on a line (stats, skills, gear), the stats'
 * {@code order} their abbreviations in the order shown, and {@code hideTitle} leaves its heading out. A derived value or
 * an attribute ({@code field:<key>}) placed on its own can have a {@code label}, what the sheet calls it instead of its
 * own name, and a {@code valueAlign}, where its value is: {@code right} (missing: at the right edge), {@code left} (right
 * after the name) or {@code below} (the name above it, centered). Some parts have a {@code look}; missing, the usual
 * one. The stats (or a stat placed on its own): {@code rows} (a name and its value a line) or {@code compact} (inline,
 * without boxes); missing, boxes. The hit points (or an HP row): {@code bars} (a bar filled as far as the current HP),
 * {@code compact} (inline, without the AP and hit roll columns) or {@code boxes} (a box each); missing, a table. The
 * Attributes section ({@code fields}): {@code list} (a name and its value a line) or {@code boxes} (the name above its
 * value, a box each); missing, side by side. The gear: {@code names} (what it does on hover) or {@code chips} (side by
 * side, a click turns one on or off); missing, a list with what each does.
 * A part with values that can be changed (the stats, a stat, the skills or a group of them, the weapons) can have a
 * {@code modifierStyle}, how a changed value is shown (a {@link se.eris.rrpg.remoterpg.domain.StatModifierStyle});
 * missing, as the campaign shows them.
 *
 * <p>A text: its {@code text} and {@code style} (heading, label or note).
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SheetLayoutNode(String id, String kind,
                              Size width, Integer weight, Integer minWidth, Size height,
                              String orientation, List<SheetLayoutNode> children, String name, String title,
                              String frame,
                              String gap, String align, Boolean wrap,
                              String part, Integer columns, List<String> order, Boolean hideTitle,
                              String label, String valueAlign, String look, String modifierStyle,
                              String text, String style) {

    public static final String BOX = "box";
    public static final String PART = "part";
    public static final String TEXT = "text";
    public static final String SPACER = "spacer";
    public static final String DIVIDER = "divider";
    public static final String ROW = "row";
    public static final String COLUMN = "column";

    /** A width ({@code fill}, {@code content} or {@code fixed}) or height ({@code content}, {@code fill}, {@code fixed}). */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Size(String mode, Integer value) {

        public static final String FILL = "fill";
        public static final String CONTENT = "content";
        public static final String FIXED = "fixed";
    }

    public static @NonNull SheetLayoutNode part(String id, String part) {
        return builder().id(id).kind(PART).part(part).build();
    }

    public static @NonNull SheetLayoutNode box(String id, String orientation, List<SheetLayoutNode> children) {
        return builder().id(id).kind(BOX).orientation(orientation).children(children).build();
    }

    /** Whether this is a box (not named as a getter, which the JSON would take for a property). */
    public boolean holdsComponents() {
        return BOX.equals(kind);
    }

    /** Whether this is a part of the sheet. */
    public boolean showsPart() {
        return PART.equals(kind);
    }
}
