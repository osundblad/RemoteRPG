package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode.Size;
import se.eris.rrpg.remoterpg.service.SheetLayoutStore.Layouts;
import se.eris.rrpg.remoterpg.repository.CampaignSkillRepository;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * How a campaign's character sheets are laid out, as in a simple UI designer: the sheet's parts (sections, skill
 * groups, single stats, values and HP rows), texts, spacers and dividers in boxes of rows and columns, with their widths,
 * weights and heights (see {@link SheetLayoutNode}). The GM saves it; everybody's sheets show it. A section the layout
 * leaves out is shown below it, so an outdated layout never hides anything. Kept in a {@link SheetLayoutStore}.
 */
@Service
public class SheetLayouts {

    /**
     * The sections every campaign's sheet has ({@code fields}: its attributes, such as a race); skill groups add
     * {@code skills:<name>}.
     */
    public static final List<String> SECTIONS =
            List.of("fields", "description", "stats", "skills", "hp", "gear", "weapons");
    public static final String GROUP_PREFIX = "skills:";
    /**
     * A single stat by abbreviation, a derived value by name, Total HP ({@code hp:total}) or a hit location by name, or
     * an attribute by key.
     */
    public static final String STAT_PREFIX = "stat:";
    public static final String VALUE_PREFIX = "value:";
    public static final String HP_PREFIX = "hp:";
    public static final String FIELD_PREFIX = "field:";
    public static final int MAX_NODES = 150;
    /** How deep boxes may be nested, the layout itself counted. */
    public static final int MAX_DEPTH = 6;
    public static final int MAX_ID = 12;
    public static final int MAX_NAME = 40;
    public static final int MAX_TEXT = 200;
    /** How long a box's name (what the designer's outline calls it) can be. */
    public static final int MAX_BOX_NAME = 40;
    /** How long the name a derived value or attribute placed on its own is given can be. */
    public static final int MAX_PART_LABEL = 40;
    public static final int MAX_COLUMNS = 6;
    public static final int MAX_WEIGHT = 12;
    public static final int MIN_FIXED = 40;
    public static final int MAX_FIXED = 1600;
    public static final int MIN_HEIGHT = 20;
    public static final int MAX_HEIGHT = 2000;
    private static final List<String> ORIENTATIONS = List.of(SheetLayoutNode.ROW, SheetLayoutNode.COLUMN);
    private static final List<String> FRAMES = List.of("none", "line", "filled");
    private static final List<String> GAPS = List.of("none", "small", "normal", "large");
    private static final List<String> ALIGNS = List.of("start", "center", "end", "stretch");
    private static final List<String> VALUE_ALIGNS = List.of("left", "right", "below");
    private static final List<String> TEXT_STYLES = List.of("heading", "label", "note");

    private final SheetLayoutStore store;
    private final CampaignSkillRepository skills;
    private final CampaignStatRepository stats;

    public SheetLayouts(SheetLayoutStore store, CampaignSkillRepository skills, CampaignStatRepository stats) {
        this.store = store;
        this.skills = skills;
        this.stats = stats;
    }

    /** The campaign's layouts: the full sheet's and the panel's (either null: the default, or following the full). */
    public Layouts get(UUID sessionId) {
        return store.find(sessionId).orElse(Layouts.NONE);
    }

    /**
     * GM: saves the campaign's layouts, the full sheet's (null: back to the default) and the Sheet panel's (null: it
     * shows the full sheet's), and returns the event telling everybody. Each is checked on its own.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, SheetLayoutNode full, SheetLayoutNode panel) {
        Authorization.requireGm(actor, sessionId);
        Set<String> groups = groupNames(sessionId);
        List<String> abbreviations = stats.findBySessionIdOrderBySortOrder(sessionId).stream()
                .map(CampaignStat::getAbbreviation).toList();
        Layouts checked = saveChecked(sessionId, full, panel, groups, abbreviations);
        return BoardEvent.sheetLayoutChanged(checked.full(), checked.panel());
    }

    /**
     * Puts the layouts from an archive into a new campaign, after checking them as a save is checked, against the
     * archive's skill groups and stats.
     */
    public void addTo(UUID sessionId, SheetLayoutNode full, SheetLayoutNode panel, Set<String> groupNames,
                      List<String> statAbbreviations) {
        saveChecked(sessionId, full, panel, groupNames, statAbbreviations);
    }

    /** Saves both layouts, each checked against the skill groups and stats; the layouts as saved. */
    private Layouts saveChecked(UUID sessionId, SheetLayoutNode full, SheetLayoutNode panel, Set<String> groupNames,
                                List<String> statAbbreviations) {
        Layouts checked = new Layouts(checked(full, groupNames, statAbbreviations),
                checked(panel, groupNames, statAbbreviations));
        store.save(sessionId, checked);
        return checked;
    }

    /**
     * Saves the {@code changed} layouts and returns the event telling everybody; null when they are as
     * {@code before}.
     */
    private BoardEvent saveIfChanged(UUID sessionId, Layouts before, Layouts changed) {
        if (changed.equals(before)) {
            return null;
        }
        store.save(sessionId, changed);
        return BoardEvent.sheetLayoutChanged(changed.full(), changed.panel());
    }

    /**
     * Skill groups were renamed (old name to new): their parts follow, in both layouts. Returns the event telling
     * everybody, or null when neither has any of them.
     */
    public BoardEvent renameGroups(UUID sessionId, Map<String, String> renamed) {
        Layouts layouts = get(sessionId);
        if (layouts.none() || renamed.isEmpty()) {
            return null;
        }
        return saveIfChanged(sessionId, layouts,
                new Layouts(renamedGroups(layouts.full(), renamed), renamedGroups(layouts.panel(), renamed)));
    }

    private static SheetLayoutNode renamedGroups(SheetLayoutNode layout, Map<String, String> renamed) {
        return layout == null ? null : renamed(layout, renamed, new HashSet<>());
    }

    /**
     * The campaign's stats were saved, {@code before} as they were: a stat whose abbreviation changed keeps its place
     * in the stats' order and as a part of its own, in both layouts. Returns the event telling everybody, or null when
     * neither has any of them.
     */
    public BoardEvent statsRenamed(UUID sessionId, List<CampaignStatDto> before, List<CampaignStatDto> after) {
        Layouts layouts = get(sessionId);
        if (layouts.none()) {
            return null;
        }
        Map<UUID, String> was = new HashMap<>();
        before.forEach(s -> was.put(s.id(), s.abbreviation()));
        Map<String, String> renamed = new LinkedHashMap<>();
        for (CampaignStatDto stat : after) {
            String old = was.get(stat.id());
            if (old != null && !old.equals(stat.abbreviation())) {
                renamed.put(old.toLowerCase(Locale.ROOT), stat.abbreviation());
            }
        }
        if (renamed.isEmpty()) {
            return null;
        }
        return saveIfChanged(sessionId, layouts,
                new Layouts(reordered(layouts.full(), renamed), reordered(layouts.panel(), renamed)));
    }

    private static SheetLayoutNode reordered(SheetLayoutNode node, Map<String, String> renamed) {
        if (node == null) {
            return null;
        }
        return walked(node, n -> {
            if (!n.showsPart()) {
                return n;
            }
            SheetLayoutNode.SheetLayoutNodeBuilder b = n.toBuilder();
            if (n.order() != null) {
                b.order(n.order().stream().map(a -> renamed.getOrDefault(a.toLowerCase(Locale.ROOT), a)).toList());
            }
            if (n.part() != null && n.part().startsWith(STAT_PREFIX)) {
                String to = renamed.get(n.part().substring(STAT_PREFIX.length()).toLowerCase(Locale.ROOT));
                if (to != null) {
                    b.part(STAT_PREFIX + to);
                }
            }
            return b.build();
        });
    }

    /** The layout with each component replaced by what {@code change} makes of it, children first. */
    private static SheetLayoutNode walked(SheetLayoutNode node, java.util.function.UnaryOperator<SheetLayoutNode> change) {
        if (node.holdsComponents() && node.children() != null) {
            node = node.toBuilder().children(node.children().stream().map(c -> walked(c, change)).toList()).build();
        }
        return change.apply(node);
    }

    /** Another campaign's layouts, which the GM can copy into this one; the panel's null when it follows the full. */
    public record Source(UUID sessionId, String name, SheetLayoutNode layout, SheetLayoutNode panelLayout) {
    }

    /**
     * GM: the layouts of the other campaigns the GM is a GM of too (of {@code campaigns}, the signed-in user's), to
     * copy into this campaign; campaigns with the default layouts are left out.
     */
    public List<Source> others(ParticipantPrincipal actor, UUID sessionId, List<SessionInfo> campaigns) {
        Authorization.requireGm(actor, sessionId);
        return campaigns.stream()
                .filter(c -> c.role() == Role.GM && !c.sessionId().equals(sessionId))
                .flatMap(c -> store.find(c.sessionId())
                        .map(l -> new Source(c.sessionId(), c.sessionName(), l.full(), l.panel())).stream())
                .toList();
    }

    /** The campaign is gone: so are its layouts. */
    public void forget(UUID sessionId) {
        store.remove(sessionId);
    }

    private Set<String> groupNames(UUID sessionId) {
        Set<String> names = new HashSet<>();
        for (CampaignSkill skill : skills.findBySessionIdOrderBySortOrder(sessionId)) {
            if (skill.isGroup()) {
                names.add(skill.getName());
            }
        }
        return names;
    }

    /**
     * The layout as stored: checked, with what does not matter left out (a weight in a column, a row's wrap when it
     * may, a box's frame when it has none…) so equal layouts are stored alike, and an id given to a component without
     * one. Null stays null.
     */
    static SheetLayoutNode checked(SheetLayoutNode layout, Set<String> groupNames, List<String> statAbbreviations) {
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
    private static int count(SheetLayoutNode node) {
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
        SheetLayoutNode node(SheetLayoutNode node, int depth, String parent) {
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
                            .build();
                }
                case SheetLayoutNode.TEXT -> b.text(text(node.text())).style(oneOf(node.style(), TEXT_STYLES,
                        "label", "A text's style")).build();
                case SheetLayoutNode.SPACER, SheetLayoutNode.DIVIDER -> b.build();
                default -> throw Errors.badRequest("A sheet layout has boxes, parts, texts, spacers and dividers, not "
                        + node.kind());
            };
        }

        private SheetLayoutNode box(SheetLayoutNode node, SheetLayoutNode.SheetLayoutNodeBuilder b, int depth) {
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
        private String id(String id) {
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
            for (String prefix : List.of(VALUE_PREFIX, HP_PREFIX, FIELD_PREFIX)) {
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
        private List<String> order(List<String> order) {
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

        private static String text(String text) {
            if (text == null || text.isBlank()) {
                throw Errors.badRequest("A text of a sheet layout needs something to say");
            }
            if (text.trim().length() > MAX_TEXT) {
                throw Errors.badRequest("A text of a sheet layout can be at most " + MAX_TEXT + " characters");
            }
            return text.trim();
        }

        /** What the sheet calls the part; null for its own name. */
        private static String label(String label) {
            if (label == null || label.isBlank()) {
                return null;
            }
            if (label.trim().length() > MAX_PART_LABEL) {
                throw Errors.badRequest("A part's display name can be at most " + MAX_PART_LABEL + " characters");
            }
            return label.trim();
        }

        /** left or below; right is left out. */
        private static String valueAlign(String align) {
            String checked = oneOf(align, VALUE_ALIGNS, "right", "A value's alignment");
            return "right".equals(checked) ? null : checked;
        }

        private static Integer columns(Integer columns) {
            if (columns == null || columns == 0) {
                return null;
            }
            if (columns < 0 || columns > MAX_COLUMNS) {
                throw Errors.badRequest("A part of a sheet layout has 1 to " + MAX_COLUMNS + " columns");
            }
            return columns;
        }

        private static Integer weight(Integer weight) {
            if (weight == null || weight == 1) {
                return null;
            }
            if (weight < 1 || weight > MAX_WEIGHT) {
                throw Errors.badRequest("A weight is 1 to " + MAX_WEIGHT);
            }
            return weight;
        }

        private static Integer minWidth(Integer minWidth) {
            if (minWidth == null) {
                return null;
            }
            if (minWidth < 0 || minWidth > MAX_FIXED) {
                throw Errors.badRequest("A minimum width is 0 to " + MAX_FIXED + " pixels");
            }
            return minWidth;
        }

        /** fill (left out), content or fixed pixels. */
        private static Size width(Size size) {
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
        private static Size height(Size size) {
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

        private static String oneOf(String value, List<String> values, String missing, String what) {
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

    /** The parts that show a name and its value: a derived value or an attribute on its own. */
    private static boolean isNamedValue(String part) {
        return part.startsWith(VALUE_PREFIX) || part.startsWith(FIELD_PREFIX);
    }

    /** The layout with the groups' parts renamed; a part that would be placed twice is left out, and so is a box left
     * empty by that. */
    private static SheetLayoutNode renamed(SheetLayoutNode node, Map<String, String> renamed, Set<String> placed) {
        if (node.showsPart()) {
            String part = node.part();
            if (part != null && part.startsWith(GROUP_PREFIX)) {
                String to = renamed.get(part.substring(GROUP_PREFIX.length()));
                if (to != null) {
                    part = GROUP_PREFIX + to;
                }
            }
            return placed.add(part) ? node.toBuilder().part(part).build() : null;
        }
        if (!node.holdsComponents()) {
            return node;
        }
        List<SheetLayoutNode> children = new ArrayList<>();
        for (SheetLayoutNode child : node.children() == null ? List.<SheetLayoutNode>of() : node.children()) {
            SheetLayoutNode kept = renamed(child, renamed, placed);
            if (kept != null && !(kept.holdsComponents() && kept.children().isEmpty())) {
                children.add(kept);
            }
        }
        return node.toBuilder().children(children).build();
    }
}
