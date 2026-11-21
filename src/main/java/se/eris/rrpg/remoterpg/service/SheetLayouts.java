package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode.Size;
import se.eris.rrpg.remoterpg.repository.CampaignSkillRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * How a campaign's character sheets are laid out: the parts of the sheet (stats, skill groups, hit points…) in rows
 * and columns, with their widths (see {@link SheetLayoutNode}). The GM saves it; everybody's sheets show it. A part the
 * layout leaves out is shown below it, so an outdated layout never hides anything. Kept in a {@link SheetLayoutStore}.
 */
@Service
public class SheetLayouts {

    /** The parts every campaign's sheet has; skill groups add {@code skills:<name>}. */
    public static final List<String> SECTIONS = List.of("description", "stats", "skills", "hp", "gear", "weapons");
    public static final String GROUP_PREFIX = "skills:";
    public static final int MAX_NODES = 60;
    /** How deep rows and columns may be nested, the layout itself counted. */
    public static final int MAX_DEPTH = 4;
    public static final int MAX_COLUMNS = 6;
    public static final int MAX_SHARE = 12;
    public static final int MIN_FIXED = 80;
    public static final int MAX_FIXED = 1200;

    private final SheetLayoutStore store;
    private final CampaignSkillRepository skills;

    public SheetLayouts(SheetLayoutStore store, CampaignSkillRepository skills) {
        this.store = store;
        this.skills = skills;
    }

    /** The campaign's layout, or null for the default one. */
    public SheetLayoutNode get(UUID sessionId) {
        return store.find(sessionId).orElse(null);
    }

    /** GM: saves the campaign's layout (null: back to the default) and returns the event telling everybody. */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, SheetLayoutNode layout) {
        Authorization.requireGm(actor, sessionId);
        SheetLayoutNode checked = checked(layout, groupNames(sessionId));
        afterCommit(() -> save(sessionId, checked));
        return BoardEvent.sheetLayoutChanged(checked);
    }

    /** Puts a layout from an archive into a new campaign, after checking it as a save is checked. */
    public void addTo(UUID sessionId, SheetLayoutNode layout, Set<String> groupNames) {
        SheetLayoutNode checked = checked(layout, groupNames);
        afterCommit(() -> save(sessionId, checked));
    }

    /**
     * Skill groups were renamed (old name to new): their blocks follow. Returns the event telling everybody, or null
     * when the layout has none of them.
     */
    public BoardEvent renameGroups(UUID sessionId, Map<String, String> renamed) {
        SheetLayoutNode layout = get(sessionId);
        if (layout == null || renamed.isEmpty()) {
            return null;
        }
        SheetLayoutNode changed = renamed(layout, renamed, new HashSet<>());
        if (changed.equals(layout)) {
            return null;
        }
        afterCommit(() -> store.save(sessionId, changed));
        return BoardEvent.sheetLayoutChanged(changed);
    }

    /** The campaign is gone: so is its layout. */
    public void forget(UUID sessionId) {
        store.remove(sessionId);
    }

    private void save(UUID sessionId, SheetLayoutNode layout) {
        if (layout == null) {
            store.remove(sessionId);
        } else {
            store.save(sessionId, layout);
        }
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
     * The layout as stored: checked, with what does not matter left out (a block's columns when automatic, a size in a
     * column…) so equal layouts are stored alike. Null stays null.
     */
    static SheetLayoutNode checked(SheetLayoutNode layout, Set<String> groupNames) {
        if (layout == null) {
            return null;
        }
        if (!SheetLayoutNode.COLUMN.equals(layout.kind())) {
            throw Errors.badRequest("A sheet layout is a column of rows and blocks");
        }
        if (count(layout) > MAX_NODES) {
            throw Errors.badRequest("A sheet layout can have at most " + MAX_NODES + " rows, columns and blocks");
        }
        return new Check(groupNames).node(layout, 1, false);
    }

    /** How many rows, columns and blocks the layout has. */
    private static int count(SheetLayoutNode node) {
        int count = 1;
        if (node != null && node.children() != null) {
            for (SheetLayoutNode child : node.children()) {
                count += count(child);
            }
        }
        return count;
    }

    /** Walks a layout, keeping the parts it places. */
    private static final class Check {

        private final Set<String> groupNames;
        private final Set<String> placed = new HashSet<>();

        Check(Set<String> groupNames) {
            this.groupNames = groupNames;
        }

        SheetLayoutNode node(SheetLayoutNode node, int depth, boolean inRow) {
            if (node == null) {
                throw Errors.badRequest("A sheet layout has an empty entry");
            }
            Size size = inRow ? size(node.size()) : null;
            if (SheetLayoutNode.BLOCK.equals(node.kind())) {
                return SheetLayoutNode.block(part(node.part()), columns(node.columns()), size);
            }
            if (!node.isGroup()) {
                throw Errors.badRequest("A sheet layout has rows, columns and blocks, not " + node.kind());
            }
            if (depth > MAX_DEPTH) {
                throw Errors.badRequest("Rows and columns can be at most " + MAX_DEPTH + " deep in a sheet layout");
            }
            List<SheetLayoutNode> children = node.children() == null ? List.of() : node.children();
            if (children.isEmpty() && depth > 1) {
                throw Errors.badRequest("A row or column of a sheet layout needs something in it");
            }
            boolean row = SheetLayoutNode.ROW.equals(node.kind());
            List<SheetLayoutNode> checked = new ArrayList<>();
            for (SheetLayoutNode child : children) {
                checked.add(node(child, depth + 1, row));
            }
            return SheetLayoutNode.group(node.kind(), size, checked);
        }

        private String part(String part) {
            if (part == null || !(SECTIONS.contains(part)
                    || part.startsWith(GROUP_PREFIX) && groupNames.contains(part.substring(GROUP_PREFIX.length())))) {
                throw Errors.badRequest("The sheet has no part " + part);
            }
            if (!placed.add(part)) {
                throw Errors.badRequest("A sheet layout places " + part + " twice");
            }
            return part;
        }

        private static Integer columns(Integer columns) {
            if (columns == null || columns == 0) {
                return null;
            }
            if (columns < 0 || columns > MAX_COLUMNS) {
                throw Errors.badRequest("A block of a sheet layout has 1 to " + MAX_COLUMNS + " columns");
            }
            return columns;
        }

        private static Size size(Size size) {
            if (size == null || size.mode() == null) {
                return null;
            }
            return switch (size.mode()) {
                case Size.AUTO -> new Size(Size.AUTO, null);
                case Size.SHARE -> {
                    int value = size.value() == null ? 1 : size.value();
                    if (value < 1 || value > MAX_SHARE) {
                        throw Errors.badRequest("A share of a row is 1 to " + MAX_SHARE);
                    }
                    yield value == 1 ? null : new Size(Size.SHARE, value);
                }
                case Size.FIXED -> {
                    if (size.value() == null || size.value() < MIN_FIXED || size.value() > MAX_FIXED) {
                        throw Errors.badRequest("A fixed width is " + MIN_FIXED + " to " + MAX_FIXED + " pixels");
                    }
                    yield size;
                }
                default -> throw Errors.badRequest("A width is auto, share or fixed, not " + size.mode());
            };
        }
    }

    /** The layout with the groups' blocks renamed; a block that would place a part twice is left out. */
    private static SheetLayoutNode renamed(SheetLayoutNode node, Map<String, String> renamed, Set<String> placed) {
        if (SheetLayoutNode.BLOCK.equals(node.kind())) {
            String part = node.part();
            if (part != null && part.startsWith(GROUP_PREFIX)) {
                String to = renamed.get(part.substring(GROUP_PREFIX.length()));
                if (to != null) {
                    part = GROUP_PREFIX + to;
                }
            }
            return placed.add(part) ? SheetLayoutNode.block(part, node.columns(), node.size()) : null;
        }
        List<SheetLayoutNode> children = new ArrayList<>();
        for (SheetLayoutNode child : node.children() == null ? List.<SheetLayoutNode>of() : node.children()) {
            SheetLayoutNode kept = renamed(child, renamed, placed);
            if (kept != null && !(kept.isGroup() && kept.children().isEmpty())) {
                children.add(kept);
            }
        }
        return SheetLayoutNode.group(node.kind(), node.size(), children);
    }

    /** Runs once the transaction under way commits (at once without one), so a rolled back change leaves no trace. */
    private static void afterCommit(Runnable action) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    action.run();
                }
            });
        } else {
            action.run();
        }
    }
}
