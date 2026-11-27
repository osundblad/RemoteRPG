package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignStatsDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * The campaign's list of stats PCs and NPCs have: the defaults a new campaign starts with, and the GM's edits. Sheets
 * refer to the stats by id, so renaming one keeps the values; deleting one deletes its values on every sheet.
 */
@Service
@Transactional
public class CampaignStats {

    public static final int MAX_STATS = 24;
    /** Derived values can roll on the tables of at most this many projects. */
    public static final int MAX_TABLES_PROJECTS = 10;
    public static final int MAX_NAME = 40;
    public static final int MAX_ABBREVIATION = 8;

    /** What a new campaign starts with. */
    public static final List<CampaignStatDto> DEFAULTS = List.of(
            new CampaignStatDto(null, "Strength", "STR"),
            new CampaignStatDto(null, "Agility", "AGI"),
            new CampaignStatDto(null, "Constitution", "CON"),
            new CampaignStatDto(null, "Size", "SIZ"),
            new CampaignStatDto(null, "Intelligence", "INT"),
            new CampaignStatDto(null, "Power", "POW"),
            new CampaignStatDto(null, "Charisma", "CHA"));

    private final CampaignStatRepository stats;
    private final CharacterSheetRepository sheets;
    private final GameSessionRepository sessions;

    private final GeneratorService generator;
    private final CharacterSheets characterSheets;
    private final SheetLayouts sheetLayouts;

    /**
     * A saved list of stats and what follows from it: the event for everybody, the sheet layout with renamed stats
     * renamed (null when no layout has any of them), and every sheet matched to the stats again.
     */
    public record Update(BoardEvent event, BoardEvent layout, List<CharacterSheets.Change> sheets) {
    }

    public CampaignStats(CampaignStatRepository stats, CharacterSheetRepository sheets,
                         GameSessionRepository sessions, GeneratorService generator, CharacterSheets characterSheets,
                         SheetLayouts sheetLayouts) {
        this.generator = generator;
        this.characterSheets = characterSheets;
        this.sheetLayouts = sheetLayouts;
        this.stats = stats;
        this.sheets = sheets;
        this.sessions = sessions;
    }

    /** Gives a new campaign the default stats. */
    public void addDefaults(UUID sessionId) {
        addAll(sessionId, DEFAULTS);
    }

    /** Adds stats to a new (e.g. imported) campaign, after checking them like an edit. */
    public void addAll(UUID sessionId, List<CampaignStatDto> list) {
        validate(list);
        for (int i = 0; i < list.size(); i++) {
            CampaignStatDto s = list.get(i);
            stats.save(new CampaignStat(sessionId, s.name().trim(), s.abbreviation().trim(), i));
        }
    }

    @Transactional(readOnly = true)
    public List<CampaignStatDto> list(UUID sessionId) {
        return stats.findBySessionIdOrderBySortOrder(sessionId).stream().map(CampaignStatDto::from).toList();
    }

    /** GM: the stats with how many sheets have a value for each. */
    @Transactional(readOnly = true)
    public CampaignStatsDto withCounts(ParticipantPrincipal actor, UUID sessionId) {
        Authorization.requireGm(actor, sessionId);
        return new CampaignStatsDto(list(sessionId), sheets.countStatValues(sessionId));
    }

    /**
     * Replaces the campaign's list (GM), and how modified stats are shown; the values of stats left out are deleted
     * from every sheet.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, UpdateCampaignStatsRequest request) {
        return update(actor, sessionId, request, null);
    }

    /**
     * As {@link #update(ParticipantPrincipal, UUID, UpdateCampaignStatsRequest, String)}, with what follows from it in
     * the same transaction: the stats renamed in the sheet layouts, and every sheet matched to the stats again.
     */
    public Update updateWithSheets(ParticipantPrincipal actor, UUID sessionId, UpdateCampaignStatsRequest request,
                                   String owner) {
        List<CampaignStatDto> before = list(sessionId);
        BoardEvent event = update(actor, sessionId, request, owner);
        BoardEvent layout = sheetLayouts.statsRenamed(sessionId, before, event.stats());
        return new Update(event, layout, characterSheets.refreshSheets(sessionId));
    }

    /**
     * As {@link #update(ParticipantPrincipal, UUID, UpdateCampaignStatsRequest)}; {@code owner} (the GM's generator
     * owner, null: none) must be able to read a tables project the derived values are newly linked to.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, UpdateCampaignStatsRequest request,
                             String owner) {
        Authorization.requireGm(actor, sessionId);
        if (request == null || request.stats() == null) {
            throw Errors.badRequest("Stats are required");
        }
        List<CampaignStatDto> list = request.stats();
        validate(list);
        GameSession session = sessions.findById(sessionId).orElseThrow(() -> Errors.notFound("Session not found"));
        Set<String> abbreviations = list.stream().map(s -> s.abbreviation().trim()).collect(Collectors.toSet());
        List<SheetField> fields;
        try {
            fields = SheetFields.checked(request.fields() == null ? session.getRules().fields() : request.fields(),
                    abbreviations);
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest(e.getMessage());
        }
        // what formulas read: the stats and the attributes
        Set<String> readable = new HashSet<>(abbreviations);
        readable.addAll(SheetFields.keys(fields));
        List<UUID> tablesProjects = request.derivedValues() == null
                ? session.getRules().tablesProjectIds()
                : request.tablesProjectIds() == null ? List.of() : request.tablesProjectIds();
        if (request.derivedValues() != null) {
            Set<String> tableNames = tableNames(tablesProjects, session.getRules().tablesProjectIds(), owner);
            try {
                DerivedValues.validate(request.derivedValues(), readable,
                        tableNames == null ? null : tableNames::contains);

            } catch (IllegalArgumentException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        OrderedLists.Merged<CampaignStat> merged = OrderedLists.merge(list,
                stats.findBySessionIdOrderBySortOrder(sessionId), CampaignStatDto::id, CampaignStat::getId,
                (s, i) -> new CampaignStat(sessionId, s.name().trim(), s.abbreviation().trim(), i),
                (s, stat, i) -> {
                    stat.setName(s.name().trim());
                    stat.setAbbreviation(s.abbreviation().trim());
                    stat.setSortOrder(i);
                }, "Unknown stat");
        List<CampaignStat> saved = merged.saved();
        stats.deleteAllById(merged.removed());
        stats.saveAll(saved);
        if (request.statModifierStyle() != null) {
            session.setRules(session.getRules().withStatModifierStyle(request.statModifierStyle()));
        }
        if (request.derivedValues() != null) {
            session.setRules(session.getRules().withDerivedValues(DerivedValues.cleaned(request.derivedValues()))
                    .withTablesProjectIds(tablesProjects));
        } else if (request.fields() != null) {
            // the derived values kept must still read only what there is
            try {
                DerivedValues.validate(session.getRules().derivedValues(), readable, DerivedValues.ANY_TABLE);
            } catch (IllegalArgumentException e) {
                throw Errors.badRequest(e.getMessage());
            }
        }
        session.setRules(session.getRules().withFields(fields));
        return BoardEvent.statsChanged(saved.stream().map(CampaignStatDto::from).toList(),
                session.getRules().statModifierStyle(), session.getRules().derivedValues(),
                session.getRules().tablesProjectIds(), session.getRules().fields());
    }

    /**
     * The names of the tables the derived values may roll on: those of the tables projects, after checking them (at
     * most {@link #MAX_TABLES_PROJECTS}, each listed once, each one the campaign already has or one {@code owner} can
     * read). Null when there are no projects, so no table may be rolled.
     */
    private Set<String> tableNames(List<UUID> tablesProjects, List<UUID> linked, String owner) {
        if (tablesProjects.size() > MAX_TABLES_PROJECTS) {
            throw Errors.badRequest("Derived values can roll on the tables of at most %d projects"
                    .formatted(MAX_TABLES_PROJECTS));
        }
        if (tablesProjects.stream().anyMatch(Objects::isNull)
                || new HashSet<>(tablesProjects).size() < tablesProjects.size()) {
            throw Errors.badRequest("Every tables project can be listed once");
        }
        for (UUID project : tablesProjects) {
            if (!linked.contains(project) && !generator.readableBy(owner, project)) {
                throw Errors.badRequest("No such tables project");
            }
        }
        if (tablesProjects.isEmpty()) {
            return null;
        }
        Set<String> tableNames = new HashSet<>();
        for (UUID project : tablesProjects) {
            tableNames.addAll(generator.tableNamesOf(project));
        }
        return tableNames;
    }

    private static void validate(List<CampaignStatDto> list) {
        if (list.size() > MAX_STATS) {
            throw Errors.badRequest("A campaign can have at most " + MAX_STATS + " stats");
        }
        Set<String> names = new HashSet<>();
        Set<String> abbreviations = new HashSet<>();
        for (CampaignStatDto s : list) {
            ListNoun.STAT.checked(s == null ? null : s.name(), MAX_NAME, names);
            if (s.abbreviation() == null || s.abbreviation().isBlank()) {
                throw Errors.badRequest("Every stat needs an abbreviation");
            }
            String abbreviation = s.abbreviation().trim();
            if (abbreviation.length() > MAX_ABBREVIATION) {
                throw Errors.badRequest("Stat abbreviations can be at most " + MAX_ABBREVIATION + " characters");
            }
            if (!abbreviations.add(abbreviation.toLowerCase(Locale.ROOT))) {
                throw Errors.badRequest("Two stats have the abbreviation " + abbreviation);
            }
        }
    }
}
