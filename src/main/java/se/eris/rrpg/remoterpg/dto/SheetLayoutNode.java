package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/**
 * A part of how a campaign's character sheets are laid out, as in a simple UI designer: a {@code row} of nodes side by
 * side, a {@code column} of nodes one below the other, or a {@code block} showing one part of the sheet. The layout
 * itself is a column. A block's {@code part} is {@code description}, {@code stats}, {@code skills} (the skills outside
 * the groups placed on their own), {@code skills:<group name>}, {@code hp}, {@code gear} or {@code weapons}; its
 * {@code columns} is how many of its items go on a line (0 or missing: as many as fit), and the stats block's
 * {@code order} the stats' abbreviations in the order it shows them (those not in it after them, in the campaign's
 * order). {@code size} is how wide the node is in a row (missing: an equal share); in a column every node is as wide
 * as the column. Groups have {@code children}, blocks do not.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record SheetLayoutNode(String kind, String part, Integer columns, Size size, List<String> order,
                              List<SheetLayoutNode> children) {

    public static final String ROW = "row";
    public static final String COLUMN = "column";
    public static final String BLOCK = "block";

    /**
     * How wide a node is in a row: {@code auto} as wide as what it shows, {@code share} a share of the row's room
     * ({@code value} the weight), {@code fixed} {@code value} pixels.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Size(String mode, Integer value) {

        public static final String AUTO = "auto";
        public static final String SHARE = "share";
        public static final String FIXED = "fixed";
    }

    public static SheetLayoutNode block(String part, Integer columns, Size size) {
        return block(part, columns, size, null);
    }

    public static SheetLayoutNode block(String part, Integer columns, Size size, List<String> order) {
        return new SheetLayoutNode(BLOCK, part, columns, size, order, null);
    }

    public static SheetLayoutNode group(String kind, Size size, List<SheetLayoutNode> children) {
        return new SheetLayoutNode(kind, null, null, size, null, children);
    }

    /** This block showing another part, with its options. */
    public SheetLayoutNode withPart(String newPart) {
        return new SheetLayoutNode(kind, newPart, columns, size, order, children);
    }

    /** This block with the stats in another order (null: the campaign's). */
    public SheetLayoutNode withOrder(List<String> newOrder) {
        return new SheetLayoutNode(kind, part, columns, size, newOrder, children);
    }

    /** Whether this is a row or a column. */
    public boolean isGroup() {
        return ROW.equals(kind) || COLUMN.equals(kind);
    }
}
