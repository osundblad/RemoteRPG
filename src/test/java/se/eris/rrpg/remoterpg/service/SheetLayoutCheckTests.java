package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode.Size;

import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

/**
 * What a sheet layout may hold ({@link SheetLayoutCheck}): each refusal with its message, and each value at its limit
 * accepted, with what does not matter left out of what is stored.
 */
class SheetLayoutCheckTests {

    private static final Set<String> GROUPS = Set.of("Magic");
    private static final List<String> STATS = List.of("STR", "DEX", "CON");

    private static SheetLayoutNode checked(SheetLayoutNode layout) {
        return SheetLayoutCheck.checked(layout, GROUPS, STATS);
    }

    /** The layout: a column with these components. */
    private static SheetLayoutNode layout(SheetLayoutNode... children) {
        return SheetLayoutNode.box("root", SheetLayoutNode.COLUMN, Arrays.asList(children));
    }

    /** The layout with a row ("r") of these components. */
    private static SheetLayoutNode inRow(SheetLayoutNode... children) {
        return layout(SheetLayoutNode.box("r", SheetLayoutNode.ROW, List.of(children)));
    }

    private static SheetLayoutNode.SheetLayoutNodeBuilder part(String part) {
        return SheetLayoutNode.builder().id("p").kind(SheetLayoutNode.PART).part(part);
    }

    private static SheetLayoutNode.SheetLayoutNodeBuilder box() {
        return SheetLayoutNode.builder().id("b").kind(SheetLayoutNode.BOX)
                .children(List.of(SheetLayoutNode.builder().id("s").kind(SheetLayoutNode.SPACER).build()));
    }

    private static SheetLayoutNode.SheetLayoutNodeBuilder text(String text) {
        return SheetLayoutNode.builder().id("t").kind(SheetLayoutNode.TEXT).text(text);
    }

    private static SheetLayoutNode spacer(String id) {
        return SheetLayoutNode.builder().id(id).kind(SheetLayoutNode.SPACER).build();
    }

    /** {@code count} spacers, ids given by the check. */
    private static SheetLayoutNode[] spacers(int count) {
        SheetLayoutNode[] spacers = new SheetLayoutNode[count];
        Arrays.fill(spacers, SheetLayoutNode.builder().kind(SheetLayoutNode.SPACER).build());
        return spacers;
    }

    /** The layout with boxes nested {@code depth} deep (itself counted), the innermost holding a spacer. */
    private static SheetLayoutNode nested(int depth) {
        SheetLayoutNode node = spacer("s");
        for (int i = depth; i > 1; i--) {
            node = SheetLayoutNode.box("b" + i, SheetLayoutNode.COLUMN, List.of(node));
        }
        return layout(node);
    }

    static Stream<Arguments> refusals() {
        SheetLayoutNode nullKind = SheetLayoutNode.builder().id("x").build();
        return Stream.of(
                argumentSet("a part as the layout", part("stats").build(), "A sheet layout is a box of components"),
                argumentSet("151 components", layout(spacers(SheetLayouts.MAX_NODES)),
                        "A sheet layout can have at most 150 components"),
                argumentSet("a null component", layout((SheetLayoutNode) null), "A sheet layout has an empty entry"),
                argumentSet("a component of no kind", layout(nullKind), "A sheet layout has an empty entry"),
                argumentSet("an unknown kind", layout(SheetLayoutNode.builder().kind("image").build()),
                        "A sheet layout has boxes, parts, texts, spacers and dividers, not image"),
                argumentSet("boxes 7 deep", nested(SheetLayouts.MAX_DEPTH + 1),
                        "Boxes can be at most 6 deep in a sheet layout"),
                argumentSet("an unknown orientation", layout(box().orientation("diagonal").build()),
                        "A box's orientation is one of row, column, not diagonal"),
                argumentSet("an empty box in the layout", layout(box().children(null).build()),
                        "A box of a sheet layout needs something in it"),
                argumentSet("a box's name of 41 characters", layout(box().name(" " + "n".repeat(41)).build()),
                        "A box's name can be at most 40 characters"),
                argumentSet("a box's title of 201 characters", layout(box().title("t".repeat(201)).build()),
                        "A box's title can be at most 200 characters"),
                argumentSet("an unknown frame", layout(box().frame("dotted").build()),
                        "A box's frame is one of none, line, filled, not dotted"),
                argumentSet("an unknown gap", layout(box().gap("huge").build()),
                        "A box's gap is one of none, small, normal, large, not huge"),
                argumentSet("an unknown alignment", layout(box().align("middle").build()),
                        "A box's alignment is one of start, center, end, stretch, not middle"),
                argumentSet("an id with other characters", layout(spacer("a.b")),
                        "A sheet layout's ids are up to 12 letters, digits, - and _"),
                argumentSet("an id of 13 characters", layout(spacer("i".repeat(13))),
                        "A sheet layout's ids are up to 12 letters, digits, - and _"),
                argumentSet("an id twice", layout(spacer("a"), spacer(" a ")),
                        "A sheet layout has two components with the id a"),
                argumentSet("a part without its part", layout(part(null).build()), "The sheet has no part null"),
                argumentSet("a section the sheet does not have", layout(part("inventory").build()),
                        "The sheet has no part inventory"),
                argumentSet("a skill group the campaign does not have", layout(part("skills:Faith").build()),
                        "The sheet has no part skills:Faith"),
                argumentSet("a stat the campaign does not have", layout(part("stat:POW").build()),
                        "The sheet has no part stat:POW"),
                argumentSet("a derived value without a name", layout(part("value: ").build()),
                        "The sheet has no part value: "),
                argumentSet("a hit location named with 41 characters", layout(part("hp:" + "h".repeat(41)).build()),
                        "The sheet has no part hp:" + "h".repeat(41)),
                argumentSet("a part placed twice", layout(part("stats").build(), part("stats").id("q").build()),
                        "A sheet layout places stats twice"),
                argumentSet("a stat placed twice, spelled apart",
                        layout(part("stat:STR").build(), part("stat: str").id("q").build()),
                        "A sheet layout places stat: str twice"),
                argumentSet("a text without text", layout(text(null).build()),
                        "A text of a sheet layout needs something to say"),
                argumentSet("a blank text", layout(text(" ").build()),
                        "A text of a sheet layout needs something to say"),
                argumentSet("a text of 201 characters", layout(text("t".repeat(201)).build()),
                        "A text of a sheet layout can be at most 200 characters"),
                argumentSet("an unknown text style", layout(text("Hi").style("bold").build()),
                        "A text's style is one of heading, label, note, not bold"),
                argumentSet("a display name of 41 characters", layout(part("value:Move").label("l".repeat(41)).build()),
                        "A part's display name can be at most 40 characters"),
                argumentSet("an unknown value alignment", layout(part("field:race").valueAlign("middle").build()),
                        "A value's alignment is one of left, right, below, not middle"),
                argumentSet("-1 columns", layout(part("gear").columns(-1).build()),
                        "A part of a sheet layout has 1 to 6 columns"),
                argumentSet("7 columns", layout(part("skills").columns(SheetLayouts.MAX_COLUMNS + 1).build()),
                        "A part of a sheet layout has 1 to 6 columns"),
                argumentSet("a weight of 0", inRow(spacer("a").toBuilder().weight(0).build()),
                        "A weight is 1 to 12"),
                argumentSet("a weight of 13", inRow(spacer("a").toBuilder().weight(13).build()),
                        "A weight is 1 to 12"),
                argumentSet("a minimum width of -1", inRow(spacer("a").toBuilder().minWidth(-1).build()),
                        "A minimum width is 0 to 1600 pixels"),
                argumentSet("a minimum width of 1601", inRow(spacer("a").toBuilder().minWidth(1601).build()),
                        "A minimum width is 0 to 1600 pixels"),
                argumentSet("an unknown width", layout(spacer("a").toBuilder().width(new Size("auto", null)).build()),
                        "A width is fill, content or fixed, not auto"),
                argumentSet("a fixed width without pixels",
                        layout(spacer("a").toBuilder().width(new Size(Size.FIXED, null)).build()),
                        "A fixed width is 40 to 1600 pixels"),
                argumentSet("a fixed width of 39",
                        layout(spacer("a").toBuilder().width(new Size(Size.FIXED, 39)).build()),
                        "A fixed width is 40 to 1600 pixels"),
                argumentSet("a fixed width of 1601",
                        layout(spacer("a").toBuilder().width(new Size(Size.FIXED, 1601)).build()),
                        "A fixed width is 40 to 1600 pixels"),
                argumentSet("an unknown height",
                        layout(spacer("a").toBuilder().height(new Size("auto", null)).build()),
                        "A height is content, fill or fixed, not auto"),
                argumentSet("a fixed height of 19",
                        layout(spacer("a").toBuilder().height(new Size(Size.FIXED, 19)).build()),
                        "A fixed height is 20 to 2000 pixels"),
                argumentSet("an unknown look of the stats", layout(part("stats").look("grid").build()),
                        "The stats' look is one of boxes, rows, compact, not grid"),
                argumentSet("a look of the stats on the hit points", layout(part("hp").look("rows").build()),
                        "The hit points' look is one of table, bars, compact, boxes, not rows"),
                argumentSet("an unknown look of the attributes", layout(part("fields").look("grid").build()),
                        "The attributes' look is one of flow, list, boxes, not grid"),
                argumentSet("an unknown look of the gear", layout(part("gear").look("rows").build()),
                        "The gear's look is one of list, names, chips, not rows"),
                argumentSet("an unknown way to show changed values",
                        layout(part("skills").modifierStyle("arrow").build()),
                        "How a changed value is shown is one of DELTA, STRUCK, CHEVRON, not arrow"),
                argumentSet("a fixed height of 2001",
                        layout(spacer("a").toBuilder().height(new Size(Size.FIXED, 2001)).build()),
                        "A fixed height is 20 to 2000 pixels"));
    }

    @ParameterizedTest
    @MethodSource
    void refusals(SheetLayoutNode layout, String message) {
        assertThatThrownBy(() -> checked(layout)).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(e.getReason()).isEqualTo(message);
        });
    }

    /** A component in a column, and as it is stored. */
    static Stream<Arguments> inAColumn() {
        return Stream.of(
                argumentSet("a box at its limits, what is its default left out",
                        box().orientation(SheetLayoutNode.COLUMN).name(" " + "n".repeat(40) + " ")
                                .title("t".repeat(200)).frame("none").gap("normal").align("start").wrap(false)
                                .build(),
                        box().orientation(SheetLayoutNode.COLUMN).name("n".repeat(40)).title("t".repeat(200)).build()),
                argumentSet("a box's blank name and title are left out, other frames, gaps and alignments kept",
                        box().name(" ").title(" ").frame("filled").gap("none").align("stretch").build(),
                        box().orientation(SheetLayoutNode.COLUMN).frame("filled").gap("none").align("stretch")
                                .build()),
                argumentSet("a row that may not wrap keeps it",
                        box().orientation(SheetLayoutNode.ROW).wrap(false).build(),
                        box().orientation(SheetLayoutNode.ROW).wrap(false).build()),
                argumentSet("a row that may wrap leaves it out",
                        box().orientation(SheetLayoutNode.ROW).wrap(true).build(),
                        box().orientation(SheetLayoutNode.ROW).build()),
                argumentSet("an id of 12 characters, trimmed", spacer(" " + "i".repeat(12) + " "),
                        spacer("i".repeat(12))),
                argumentSet("a weight and minimum width in a column are left out",
                        spacer("a").toBuilder().weight(99).minWidth(-5).build(), spacer("a")),
                argumentSet("a fill width and content height are left out",
                        spacer("a").toBuilder().width(new Size(Size.FILL, 9)).height(new Size(Size.CONTENT, 9))
                                .build(), spacer("a")),
                argumentSet("sizes without a mode are left out",
                        spacer("a").toBuilder().width(new Size(null, 9)).height(new Size(null, 9)).build(),
                        spacer("a")),
                argumentSet("a content width and fill height are kept, without pixels",
                        spacer("a").toBuilder().width(new Size(Size.CONTENT, 9)).height(new Size(Size.FILL, 9))
                                .build(),
                        spacer("a").toBuilder().width(new Size(Size.CONTENT, null)).height(new Size(Size.FILL, null))
                                .build()),
                argumentSet("fixed sizes at their least",
                        spacer("a").toBuilder().width(new Size(Size.FIXED, 40)).height(new Size(Size.FIXED, 20))
                                .build(),
                        spacer("a").toBuilder().width(new Size(Size.FIXED, 40)).height(new Size(Size.FIXED, 20))
                                .build()),
                argumentSet("fixed sizes at their most",
                        spacer("a").toBuilder().width(new Size(Size.FIXED, 1600)).height(new Size(Size.FIXED, 2000))
                                .build(),
                        spacer("a").toBuilder().width(new Size(Size.FIXED, 1600)).height(new Size(Size.FIXED, 2000))
                                .build()),
                argumentSet("a divider", SheetLayoutNode.builder().id("d").kind(SheetLayoutNode.DIVIDER).build(),
                        SheetLayoutNode.builder().id("d").kind(SheetLayoutNode.DIVIDER).build()),
                argumentSet("a text of 200 characters, a label by default",
                        text(" " + "t".repeat(200) + " ").build(), text("t".repeat(200)).style("label").build()),
                argumentSet("a heading", text("Hi").style("heading").build(), text("Hi").style("heading").build()),
                argumentSet("6 columns of gear, its title hidden",
                        part("gear").columns(SheetLayouts.MAX_COLUMNS).hideTitle(true).build(),
                        part("gear").columns(SheetLayouts.MAX_COLUMNS).hideTitle(true).build()),
                argumentSet("0 columns of skills and a shown title are left out",
                        part("skills").columns(0).hideTitle(false).build(), part("skills").build()),
                argumentSet("a skill group's columns", part("skills:Magic").columns(1).build(),
                        part("skills:Magic").columns(1).build()),
                argumentSet("columns of a part that has none are left out", part("hp").columns(3).build(),
                        part("hp").build()),
                argumentSet("a stat as the campaign spells it", part("stat: str ").build(),
                        part("stat:STR").build()),
                argumentSet("a derived value's label of 40 characters, its value below",
                        part("value:Move").label(" " + "l".repeat(40) + " ").valueAlign("below").build(),
                        part("value:Move").label("l".repeat(40)).valueAlign("below").build()),
                argumentSet("an attribute's blank label and value at the right are left out",
                        part("field:race").label(" ").valueAlign("right").build(), part("field:race").build()),
                argumentSet("a label and value alignment of a part that is no value are left out",
                        part("hp:Head").label("Top").valueAlign("nowhere").build(), part("hp:Head").build()),
                argumentSet("a derived value named with 40 characters", part("value:" + "v".repeat(40)).build(),
                        part("value:" + "v".repeat(40)).build()),
                argumentSet("the stats in the campaign's order leave the order out",
                        part("stats").order(List.of("str", "Dex")).build(), part("stats").build()),
                argumentSet("the stats in another order keep the campaign's spelling, each once",
                        part("stats").order(Arrays.asList("dex", null, "POW", " DEX", "str")).build(),
                        part("stats").order(List.of("DEX", "STR")).build()),
                argumentSet("the stats in an order of none they have leave the order out",
                        part("stats").order(List.of("POW")).build(), part("stats").build()),
                argumentSet("the stats in rows, changed values struck through",
                        part("stats").look("rows").modifierStyle("STRUCK").build(),
                        part("stats").look("rows").modifierStyle("STRUCK").build()),
                argumentSet("a stat on its own, compact, its changed value with the change",
                        part("stat:STR").look("compact").modifierStyle("DELTA").build(),
                        part("stat:STR").look("compact").modifierStyle("DELTA").build()),
                argumentSet("the stats in boxes leave the look out", part("stats").look("boxes").build(),
                        part("stats").build()),
                argumentSet("the skills keep how a changed value is shown",
                        part("skills").modifierStyle("CHEVRON").build(),
                        part("skills").modifierStyle("CHEVRON").build()),
                argumentSet("a skill group's changed values", part("skills:Magic").modifierStyle("DELTA").build(),
                        part("skills:Magic").modifierStyle("DELTA").build()),
                argumentSet("the weapons' changed values", part("weapons").modifierStyle("STRUCK").build(),
                        part("weapons").modifierStyle("STRUCK").build()),
                argumentSet("a look and changed values of parts that have neither are left out",
                        part("description").look("rows").modifierStyle("DELTA").build(), part("description").build()),
                argumentSet("the hit points as bars", part("hp").look("bars").build(), part("hp").look("bars").build()),
                argumentSet("an HP row on its own in a box", part("hp:total").look("boxes").build(),
                        part("hp:total").look("boxes").build()),
                argumentSet("the hit points as a table leave the look out", part("hp").look("table").build(),
                        part("hp").build()),
                argumentSet("the attributes in a list", part("fields").look("list").build(),
                        part("fields").look("list").build()),
                argumentSet("the attributes side by side leave the look out", part("fields").look("flow").build(),
                        part("fields").build()),
                argumentSet("the gear as chips", part("gear").look("chips").build(),
                        part("gear").look("chips").build()),
                argumentSet("the gear as a list leaves the look out", part("gear").look("list").build(),
                        part("gear").build()),
                argumentSet("an attribute on its own has no look", part("field:race").look("list").build(),
                        part("field:race").build()),
                argumentSet("the skills have no look", part("skills").look("compact").build(),
                        part("skills").build()));
    }

    @ParameterizedTest
    @MethodSource
    void inAColumn(SheetLayoutNode component, SheetLayoutNode stored) {
        assertThat(checked(layout(component)).children()).containsExactly(stored);
    }

    /** A component in a row, and as it is stored. */
    static Stream<Arguments> inARow() {
        return Stream.of(
                argumentSet("weights of 1 are left out", spacer("a").toBuilder().weight(1).build(), spacer("a")),
                argumentSet("a weight of 12 and a minimum width of 0",
                        spacer("a").toBuilder().weight(12).minWidth(0).build(),
                        spacer("a").toBuilder().weight(12).minWidth(0).build()),
                argumentSet("a minimum width of 1600", spacer("a").toBuilder().minWidth(1600).build(),
                        spacer("a").toBuilder().minWidth(1600).build()),
                argumentSet("the weight of what does not fill is left out",
                        spacer("a").toBuilder().weight(5).width(new Size(Size.CONTENT, null)).build(),
                        spacer("a").toBuilder().width(new Size(Size.CONTENT, null)).build()));
    }

    @ParameterizedTest
    @MethodSource
    void inARow(SheetLayoutNode component, SheetLayoutNode stored) {
        assertThat(checked(inRow(component)).children()).singleElement()
                .satisfies(row -> assertThat(row.children()).containsExactly(stored));
    }

    /** The limits of the layout as a whole, accepted at their edges. */
    static Stream<Arguments> wholeLayouts() {
        return Stream.of(
                argumentSet("150 components", layout(spacers(SheetLayouts.MAX_NODES - 1)),
                        SheetLayouts.MAX_NODES - 1),
                argumentSet("boxes 6 deep", nested(SheetLayouts.MAX_DEPTH), 1),
                argumentSet("an empty layout", SheetLayoutNode.builder().id("root").kind(SheetLayoutNode.BOX).build(),
                        0));
    }

    @ParameterizedTest
    @MethodSource
    void wholeLayouts(SheetLayoutNode layout, int children) {
        SheetLayoutNode stored = checked(layout);

        assertThat(stored.children()).hasSize(children);
        assertThat(stored.orientation()).isEqualTo(SheetLayoutNode.COLUMN);
    }

    @Test
    void noLayoutStaysNone() {
        assertThat(checked(null)).isNull();
    }

    /** A component without an id is given one of its own, as is one whose id is blank. */
    @Test
    void componentsWithoutIdsAreGivenNewOnes() {
        SheetLayoutNode stored = checked(layout(spacers(2)[0], spacer(" ")));

        assertThat(stored.children()).extracting(SheetLayoutNode::id).doesNotContainNull()
                .allMatch(id -> id.matches("n[0-9a-f]{8}")).doesNotHaveDuplicates();
    }

    /** The layout's own width and height are left out: it fills the sheet. */
    @Test
    void theLayoutsOwnSizeIsLeftOut() {
        SheetLayoutNode layout = layout(spacer("a")).toBuilder().width(new Size(Size.FIXED, 100))
                .height(new Size(Size.FILL, null)).build();

        SheetLayoutNode stored = checked(layout);

        assertThat(stored.width()).isNull();
        assertThat(stored.height()).isNull();
    }
}
