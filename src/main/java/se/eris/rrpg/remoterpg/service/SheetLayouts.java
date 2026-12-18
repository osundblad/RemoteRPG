package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignSkill;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.repository.CampaignSkillRepository;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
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
 * leaves out is shown below it, so an outdated layout never hides anything. What a layout may hold is
 * {@link SheetLayoutCheck}'s.
 * <p>
 * The layouts are kept with their campaign, in two JSON columns of its row ({@code sheet_layout} and
 * {@code sheet_panel_layout}). A save joins the transaction under way (an archive's import, a skill group's rename), so
 * it is undone with it; the campaign's other columns are left as they are ({@code GameSession} writes only what
 * changed). The layouts go when the campaign does.
 */
@Service
@Transactional
public class SheetLayouts {

    /**
     * A campaign's two layouts: the full sheet's (null: the default layout) and the Sheet panel's (null: the panel
     * shows the full sheet's).
     */
    public record Layouts(SheetLayoutNode full, SheetLayoutNode panel) {

        public static final Layouts NONE = new Layouts(null, null);

        /** Neither is set: the campaign uses the default layout everywhere. */
        public boolean none() {
            return full == null && panel == null;
        }

        /** The layouts of the campaign. */
        static @NonNull Layouts of(GameSession campaign) {
            return new Layouts(campaign.getSheetLayout(), campaign.getSheetPanelLayout());
        }
    }

    /**
     * The sections every campaign's sheet has ({@code fields}: its attributes, such as a race; {@code resources}: what
     * it spends and gets back); skill groups add {@code skills:<name>}.
     */
    public static final List<String> SECTIONS =
            List.of("fields", "description", "stats", "skills", "hp", "gear", "weapons", "resources");
    public static final String GROUP_PREFIX = "skills:";
    /**
     * A single stat by abbreviation, a derived value by name, Total HP ({@code hp:total}) or a hit location by name,
     * an attribute by key, or a resource by name.
     */
    public static final String STAT_PREFIX = "stat:";
    public static final String VALUE_PREFIX = "value:";
    public static final String HP_PREFIX = "hp:";
    public static final String FIELD_PREFIX = "field:";
    public static final String RESOURCE_PREFIX = "resource:";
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

    private final GameSessionRepository sessions;
    private final CampaignSkillRepository skills;
    private final CampaignStatRepository stats;

    public SheetLayouts(GameSessionRepository sessions, CampaignSkillRepository skills, CampaignStatRepository stats) {
        this.sessions = sessions;
        this.skills = skills;
        this.stats = stats;
    }

    /**
     * The campaign's layouts: the full sheet's and the panel's (either null: the default, or following the full); none
     * for a campaign there is none of.
     */
    @Transactional(readOnly = true)
    public Layouts get(UUID sessionId) {
        return sessions.findById(sessionId).map(Layouts::of).orElse(Layouts.NONE);
    }

    /** Keeps the campaign's layouts; nothing for a campaign there is none of. */
    private void save(UUID sessionId, Layouts layouts) {
        sessions.findById(sessionId).ifPresent(session -> {
            session.setSheetLayout(layouts.full());
            session.setSheetPanelLayout(layouts.panel());
        });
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
        Layouts checked = new Layouts(SheetLayoutCheck.checked(full, groupNames, statAbbreviations),
                SheetLayoutCheck.checked(panel, groupNames, statAbbreviations));
        save(sessionId, checked);
        return checked;
    }

    /**
     * Saves the {@code changed} layouts and returns the event telling everybody; null when they are as
     * {@code before}.
     */
    private @Nullable BoardEvent saveIfChanged(UUID sessionId, Layouts before, Layouts changed) {
        if (changed.equals(before)) {
            return null;
        }
        save(sessionId, changed);
        return BoardEvent.sheetLayoutChanged(changed.full(), changed.panel());
    }

    /**
     * Skill groups were renamed (old name to new): their parts follow, in both layouts. Returns the event telling
     * everybody, or null when neither has any of them.
     */
    public @Nullable BoardEvent renameGroups(UUID sessionId, Map<String, String> renamed) {
        Layouts layouts = get(sessionId);
        if (layouts.none() || renamed.isEmpty()) {
            return null;
        }
        return saveIfChanged(sessionId, layouts,
                new Layouts(renamedGroups(layouts.full(), renamed), renamedGroups(layouts.panel(), renamed)));
    }

    private static @Nullable SheetLayoutNode renamedGroups(@Nullable SheetLayoutNode layout,
                                                           Map<String, String> renamed) {
        return layout == null ? null : renamed(layout, renamed, new HashSet<>());
    }

    /**
     * The campaign's stats were saved, {@code before} as they were: a stat whose abbreviation changed keeps its place
     * in the stats' order and as a part of its own, in both layouts. Returns the event telling everybody, or null when
     * neither has any of them.
     */
    public @Nullable BoardEvent statsRenamed(UUID sessionId, List<CampaignStatDto> before,
                                             List<CampaignStatDto> after) {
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

    private static @Nullable SheetLayoutNode reordered(@Nullable SheetLayoutNode node, Map<String, String> renamed) {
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
     * copy into this campaign; campaigns with the default layouts are left out. Read as committed, from the database:
     * the other campaigns' play state is not read into memory for them.
     */
    @Transactional(readOnly = true)
    public List<Source> others(ParticipantPrincipal actor, UUID sessionId, List<SessionInfo> campaigns) {
        Authorization.requireGm(actor, sessionId);
        List<SessionInfo> others = campaigns.stream()
                .filter(c -> c.role() == Role.GM && !c.sessionId().equals(sessionId))
                .toList();
        Map<UUID, GameSession> committed = sessions.findCommitted(others.stream().map(SessionInfo::sessionId).toList());
        List<Source> sources = new ArrayList<>();
        for (SessionInfo campaign : others) {
            GameSession found = committed.get(campaign.sessionId());
            Layouts layouts = found == null ? Layouts.NONE : Layouts.of(found);
            if (!layouts.none()) {
                sources.add(new Source(campaign.sessionId(), campaign.sessionName(), layouts.full(), layouts.panel()));
            }
        }
        return sources;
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

    /** The layout with the groups' parts renamed; a part that would be placed twice is left out, and so is a box left
     * empty by that. */
    private static @Nullable SheetLayoutNode renamed(SheetLayoutNode node, Map<String, String> renamed,
                                                     Set<String> placed) {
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
