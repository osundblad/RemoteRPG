package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode.Size;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.SheetLayouts.*;

/**
 * What a sheet layout may hold (see {@link SheetLayouts}), checked when it is saved or comes with an archive: the
 * campaign's parts, each placed once, ids of their own, and the sizes, styles and depths within their limits. What
 * does not matter is left out, so equal layouts are stored alike.
 */
final class SheetLayoutCheck {

    private static final List<String> ORIENTATIONS = List.of(SheetLayoutNode.ROW, SheetLayoutNode.COLUMN);
    private static final List<String> FRAMES = List.of("none", "line", "filled");
    private static final List<String> GAPS = List.of("none", "small", "normal", "large");
    private static final List<String> ALIGNS = List.of("start", "center", "end", "stretch");
    private static final List<String> VALUE_ALIGNS = List.of("left", "right", "below");
    /** The looks of the stats (or a stat), the first the usual one, which is left out. */
    private static final List<String> STAT_LOOKS = List.of("boxes", "rows", "compact");
    /** The looks of the hit points (or an HP row), the first the usual one. */
    private static final List<String> HP_LOOKS = List.of("table", "bars", "compact", "boxes");
    /** The looks of the Attributes section, the first the usual one. */
    private static final List<String> FIELDS_LOOKS = List.of("flow", "list", "boxes");
    /** The looks of the gear, the first the usual one. */
    private static final List<String> GEAR_LOOKS = List.of("list", "names", "chips");
    /** The looks of the resources (or a resource), the first the usual one. */
    private static final List<String> RESOURCE_LOOKS = List.of("rows", "bars", "compact");
    private static final List<String> MODIFIER_STYLES =
            Arrays.stream(StatModifierStyle.values()).map(Enum::name).toList();
    private static final List<String> TEXT_STYLES = List.of("heading", "label", "note");

    private SheetLayoutCheck() {
    }

    /**
     * The layout as stored: checked, with what does not matter left out (a weight in a column, a row's wrap when it
     * may, a box's frame when it has none…) so equal layouts are stored alike, and an id given to a component without
     * one. Null stays null.
     */
    static @Nullable SheetLayoutNode checked(@Nullable SheetLayoutNode layout, Set<String> groupNames,
                                             List<String> statAbbreviations) {
        if (layout == null) {
            return null;
        }
        if (!layout.holdsComponents()) {
            throw Errors.badRequest("A sheet layout is a box of components");
        }
        if (count(layout) > MAX_NODES) {
            throw Errors.badRequest("A sheet layout can have at most " + MAX_NODES + " components");
        }
        return new Check(groupNames, statAbbreviations).node(layout, 1, null);
    }

    /** How many components the layout has. */
    private static int count(@Nullable SheetLayoutNode node) {
        int count = 1;
        if (node != null && node.children() != null) {
            for (SheetLayoutNode child : node.children()) {
                count += count(child);
            }
        }
        return count;
    }

    /** Walks a layout, keeping the parts it places and the ids it has. */
    private static final class Check {

        private final Set<String> groupNames;
        /** The campaign's stats by their abbreviation in lower case. */
        private final Map<String, String> stats = new LinkedHashMap<>();
        private final Set<String> placed = new HashSet<>();
        private final Set<String> ids = new HashSet<>();

        Check(Set<String> groupNames, List<String> statAbbreviations) {
            this.groupNames = groupNames;
            statAbbreviations.forEach(a -> stats.put(a.toLowerCase(Locale.ROOT), a));
        }

        /** A component, checked; {@code parent} is the orientation of the box it is in (null: the layout itself). */
        SheetLayoutNode node(SheetLayoutNode node, int depth, @Nullable String parent) {
            if (node == null || node.kind() == null) {
                throw Errors.badRequest("A sheet layout has an empty entry");
            }
            boolean inRow = SheetLayoutNode.ROW.equals(parent);
            Size width = width(node.width());
            boolean fills = width == null;
            SheetLayoutNode.SheetLayoutNodeBuilder b = SheetLayoutNode.builder()
                    .id(id(node.id()))
                    .kind(node.kind())
                    .width(parent == null ? null : width)
                    .weight(inRow && fills ? weight(node.weight()) : null)
                    .minWidth(inRow ? minWidth(node.minWidth()) : null)
                    .height(parent == null ? null : height(node.height()));
            return switch (node.kind()) {
                case SheetLayoutNode.BOX -> box(node, b, depth);
                case SheetLayoutNode.PART -> {
                    String part = part(node.part());
                    yield b.part(part)
                            .columns(hasColumns(part) ? columns(node.columns()) : null)
                            .order("stats".equals(part) ? order(node.order()) : null)
                            .hideTitle(Boolean.TRUE.equals(node.hideTitle()) ? true : null)
                            .label(isNamedValue(part) ? label(node.label()) : null)
                            .valueAlign(isNamedValue(part) ? valueAlign(node.valueAlign()) : null)
                            .look(look(part, node.look()))
                            .modifierStyle(hasChangedValues(part) ? modifierStyle(node.modifierStyle()) : null)
                            .build();
                }
                case SheetLayoutNode.TEXT -> b.text(text(node.text())).style(oneOf(node.style(), TEXT_STYLES,
                        "label", "A text's style")).build();
                case SheetLayoutNode.SPACER, SheetLayoutNode.DIVIDER -> b.build();
                default -> throw Errors.badRequest("A sheet layout has boxes, parts, texts, spacers and dividers, not "
                        + node.kind());
            };
        }

        private @NonNull SheetLayoutNode box(SheetLayoutNode node, SheetLayoutNode.SheetLayoutNodeBuilder b,
                                             int depth) {
            if (depth > MAX_DEPTH) {
                throw Errors.badRequest("Boxes can be at most " + MAX_DEPTH + " deep in a sheet layout");
            }
            String orientation = oneOf(node.orientation(), ORIENTATIONS, SheetLayoutNode.COLUMN, "A box's orientation");
            List<SheetLayoutNode> children = node.children() == null ? List.of() : node.children();
            if (children.isEmpty() && depth > 1) {
                throw Errors.badRequest("A box of a sheet layout needs something in it");
            }
            List<SheetLayoutNode> checked = new ArrayList<>();
            for (SheetLayoutNode child : children) {
                checked.add(node(child, depth + 1, orientation));
            }
            String name = node.name() == null || node.name().isBlank() ? null : node.name().trim();
            if (name != null && name.length() > MAX_BOX_NAME) {
                throw Errors.badRequest("A box's name can be at most " + MAX_BOX_NAME + " characters");
            }
            String title = node.title() == null || node.title().isBlank() ? null : node.title().trim();
            if (title != null && title.length() > MAX_TEXT) {
                throw Errors.badRequest("A box's title can be at most " + MAX_TEXT + " characters");
            }
            String frame = oneOf(node.frame(), FRAMES, "none", "A box's frame");
            String gap = oneOf(node.gap(), GAPS, "normal", "A box's gap");
            String align = oneOf(node.align(), ALIGNS, "start", "A box's alignment");
            return b.orientation(orientation)
                    .children(checked)
                    .name(name)
                    .title(title)
                    .frame("none".equals(frame) ? null : frame)
                    .gap("normal".equals(gap) ? null : gap)
                    .align("start".equals(align) ? null : align)
                    .wrap(SheetLayoutNode.ROW.equals(orientation) && Boolean.FALSE.equals(node.wrap()) ? false : null)
                    .build();
        }

        /** The component's id, or a new one when it has none; ids are letters, digits, - and _, each used once. */
        private String id(@Nullable String id) {
            String checked = id == null || id.isBlank() ? newId() : id.trim();
            if (checked.length() > MAX_ID || !checked.matches("[A-Za-z0-9_-]+")) {
                throw Errors.badRequest("A sheet layout's ids are up to " + MAX_ID + " letters, digits, - and _");
            }
            if (!ids.add(checked)) {
                throw Errors.badRequest("A sheet layout has two components with the id " + checked);
            }
            return checked;
        }

        private String newId() {
            String id;
            do {
                id = "n" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
            } while (ids.contains(id));
            return id;
        }

        private String part(String part) {
            if (part == null || !known(part)) {
                throw Errors.badRequest("The sheet has no part " + part);
            }
            String checked = part.startsWith(STAT_PREFIX)
                    ? STAT_PREFIX + stats.get(part.substring(STAT_PREFIX.length()).trim().toLowerCase(Locale.ROOT))
                    : part;
            if (!placed.add(checked.toLowerCase(Locale.ROOT))) {
                throw Errors.badRequest("A sheet layout places " + part + " twice");
            }
            return checked;
        }

        private boolean known(String part) {
            if (SECTIONS.contains(part)) {
                return true;
            }
            if (part.startsWith(GROUP_PREFIX)) {
                return groupNames.contains(part.substring(GROUP_PREFIX.length()));
            }
            if (part.startsWith(STAT_PREFIX)) {
                return stats.containsKey(part.substring(STAT_PREFIX.length()).trim().toLowerCase(Locale.ROOT));
            }
            for (String prefix : List.of(VALUE_PREFIX, HP_PREFIX, FIELD_PREFIX, RESOURCE_PREFIX)) {
                if (part.startsWith(prefix)) {
                    String name = part.substring(prefix.length());
                    return !name.isBlank() && name.length() <= MAX_NAME;
                }
            }
            return false;
        }

        /**
         * The stats' order as the campaign spells its abbreviations, each once; one the campaign does not have (taken
         * away since) is left out, and the order is left out when it is the campaign's own.
         */
        private @Nullable List<String> order(@Nullable List<String> order) {
            if (order == null) {
                return null;
            }
            List<String> known = new ArrayList<>();
            for (String abbreviation : order) {
                String stat = abbreviation == null ? null : stats.get(abbreviation.trim().toLowerCase(Locale.ROOT));
                if (stat != null && !known.contains(stat)) {
                    known.add(stat);
                }
            }
            List<String> campaigns = new ArrayList<>(stats.values());
            return known.isEmpty() || campaigns.subList(0, known.size()).equals(known) ? null : known;
        }

        private static @NonNull String text(String text) {
            if (text == null || text.isBlank()) {
                throw Errors.badRequest("A text of a sheet layout needs something to say");
            }
            if (text.trim().length() > MAX_TEXT) {
                throw Errors.badRequest("A text of a sheet layout can be at most " + MAX_TEXT + " characters");
            }
            return text.trim();
        }

        /** What the sheet calls the part; null for its own name. */
        private static @Nullable String label(@Nullable String label) {
            if (label == null || label.isBlank()) {
                return null;
            }
            if (label.trim().length() > MAX_PART_LABEL) {
                throw Errors.badRequest("A part's display name can be at most " + MAX_PART_LABEL + " characters");
            }
            return label.trim();
        }

        /** left or below; right is left out. */
        private static @Nullable String valueAlign(String align) {
            String checked = oneOf(align, VALUE_ALIGNS, "right", "A value's alignment");
            return "right".equals(checked) ? null : checked;
        }

        /** The part's look, one of its looks; the usual one (the first) is left out, as is any on a part without looks. */
        private static @Nullable String look(String part, String look) {
            List<String> looks = looksOf(part);
            if (looks.isEmpty()) {
                return null;
            }
            String checked = oneOf(look, looks, looks.getFirst(), lookName(part));
            return looks.getFirst().equals(checked) ? null : checked;
        }

        /** What a refused look is said to be of. */
        private static String lookName(String part) {
            return switch (part) {
                case "fields" -> "The attributes' look";
                case "gear" -> "The gear's look";
                case "resources" -> "The resources' look";
                default -> isStats(part) ? "The stats' look"
                        : part.startsWith(RESOURCE_PREFIX) ? "The resource's look" : "The hit points' look";
            };
        }

        /** How the part shows a changed value; null for as the campaign shows them. */
        private static String modifierStyle(String style) {
            return oneOf(style, MODIFIER_STYLES, null, "How a changed value is shown");
        }

        private static @Nullable Integer columns(@Nullable Integer columns) {
            if (columns == null || columns == 0) {
                return null;
            }
            if (columns < 0 || columns > MAX_COLUMNS) {
                throw Errors.badRequest("A part of a sheet layout has 1 to " + MAX_COLUMNS + " columns");
            }
            return columns;
        }

        private static @Nullable Integer weight(@Nullable Integer weight) {
            if (weight == null || weight == 1) {
                return null;
            }
            if (weight < 1 || weight > MAX_WEIGHT) {
                throw Errors.badRequest("A weight is 1 to " + MAX_WEIGHT);
            }
            return weight;
        }

        private static @Nullable Integer minWidth(@Nullable Integer minWidth) {
            if (minWidth == null) {
                return null;
            }
            if (minWidth < 0 || minWidth > MAX_FIXED) {
                throw Errors.badRequest("A minimum width is 0 to " + MAX_FIXED + " pixels");
            }
            return minWidth;
        }

        /** fill (left out), content or fixed pixels. */
        private static @Nullable Size width(@Nullable Size size) {
            if (size == null || size.mode() == null || Size.FILL.equals(size.mode())) {
                return null;
            }
            return switch (size.mode()) {
                case Size.CONTENT -> new Size(Size.CONTENT, null);
                case Size.FIXED -> new Size(Size.FIXED, pixels(size.value(), MIN_FIXED, MAX_FIXED, "width"));
                default -> throw Errors.badRequest("A width is fill, content or fixed, not " + size.mode());
            };
        }

        /** content (left out), fill or fixed pixels. */
        private static @Nullable Size height(@Nullable Size size) {
            if (size == null || size.mode() == null || Size.CONTENT.equals(size.mode())) {
                return null;
            }
            return switch (size.mode()) {
                case Size.FILL -> new Size(Size.FILL, null);
                case Size.FIXED -> new Size(Size.FIXED, pixels(size.value(), MIN_HEIGHT, MAX_HEIGHT, "height"));
                default -> throw Errors.badRequest("A height is content, fill or fixed, not " + size.mode());
            };
        }

        private static int pixels(Integer value, int min, int max, String what) {
            if (value == null || value < min || value > max) {
                throw Errors.badRequest("A fixed " + what + " is " + min + " to " + max + " pixels");
            }
            return value;
        }

        private static String oneOf(@Nullable String value, List<String> values, String missing, String what) {
            if (value == null) {
                return missing;
            }
            if (!values.contains(value)) {
                throw Errors.badRequest(what + " is one of " + String.join(", ", values) + ", not " + value);
            }
            return value;
        }
    }

    /** The parts whose items can be put in columns. */
    private static boolean hasColumns(String part) {
        return "stats".equals(part) || "gear".equals(part) || "skills".equals(part) || part.startsWith(GROUP_PREFIX);
    }

    /** The stats, or a stat on its own. */
    private static boolean isStats(String part) {
        return "stats".equals(part) || part.startsWith(STAT_PREFIX);
    }

    /**
     * The looks a part can have, the usual one first: the stats (or a stat), the hit points (or an HP row), the
     * Attributes section, the gear and the resources (or a resource); none for the rest.
     */
    private static List<String> looksOf(String part) {
        if (isStats(part)) {
            return STAT_LOOKS;
        }
        if ("hp".equals(part) || part.startsWith(HP_PREFIX)) {
            return HP_LOOKS;
        }
        if (part.startsWith(RESOURCE_PREFIX)) {
            return RESOURCE_LOOKS;
        }
        return switch (part) {
            case "fields" -> FIELDS_LOOKS;
            case "gear" -> GEAR_LOOKS;
            case "resources" -> RESOURCE_LOOKS;
            default -> List.of();
        };
    }

    /** The parts that show values a sheet can have changed (by gear or for a while): stats, skills and weapons. */
    private static boolean hasChangedValues(String part) {
        return isStats(part) || "skills".equals(part) || part.startsWith(GROUP_PREFIX) || "weapons".equals(part);
    }

    /** The parts that show a name and its value: a derived value or an attribute on its own. */
    private static boolean isNamedValue(String part) {
        return part.startsWith(VALUE_PREFIX) || part.startsWith(FIELD_PREFIX);
    }
}
