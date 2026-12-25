package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.dto.AddedHitLocationTablesDto;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationDto.Box;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.HitLocationRepository;
import se.eris.rrpg.remoterpg.repository.HitLocationTableRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.SheetImporter.key;

/**
 * The campaign's hit point settings: whether they are tracked, whether there is Total HP, and the hit location tables
 * (humanoid, four-legged animal, ...), each with hit locations hit by a range of rolls of a die (RuneQuest style). A
 * table may be rolled on in several ways (melee, ranged, ...), each with its own die and its own range per location. A
 * new campaign gets a humanoid table with one roll, on a d20; removing every location leaves only Total HP (D&D style).
 */
@Service
@Transactional
public class HitLocations {

    /** The die hit locations are rolled with in a new campaign, and the fewest and most sides one may have. */
    public static final int DEFAULT_DIE = 20;
    public static final int MIN_DIE = 2;
    public static final int MAX_DIE = 100;
    public static final int MAX_LOCATIONS = 24;
    public static final int MAX_NAME = 40;
    public static final int MAX_TABLES = 12;
    /** The most ways a table may be rolled on (melee, ranged, ...). */
    public static final int MAX_ROLLS = 6;
    /** The highest number a hit location may have. */
    public static final int MAX_NUMBER = 999;
    /** The grid the boxes of the figure of a body are placed on, in cells. */
    public static final int GRID_COLUMNS = 14;
    public static final int GRID_ROWS = 10;

    /**
     * What a new campaign starts with: a humanoid on a d20, from the feet up, placed as a figure facing the viewer
     * (its right side on the left).
     */
    public static final List<HitLocationDto> DEFAULTS = List.of(
            new HitLocationDto(null, "Right leg", RollRange.only(1, 3), new Box(2, 6, 2, 3)),
            new HitLocationDto(null, "Left leg", RollRange.only(4, 6), new Box(4, 6, 2, 3)),
            new HitLocationDto(null, "Abdomen", RollRange.only(7, 9), new Box(2, 4, 4, 2)),
            new HitLocationDto(null, "Chest", RollRange.only(10, 12), new Box(2, 2, 4, 2)),
            new HitLocationDto(null, "Right arm", RollRange.only(13, 15), new Box(0, 2, 2, 4)),
            new HitLocationDto(null, "Left arm", RollRange.only(16, 18), new Box(6, 2, 2, 4)),
            new HitLocationDto(null, "Head", RollRange.only(19, 20), new Box(3, 0, 2, 2)));
    /** Where Total HP sits beside the default humanoid: the top left corner, clear of the head and the arm. */
    public static final Box DEFAULT_TOTAL_BOX = new Box(0, 0, 2, 2);
    /** The single table of a new campaign. */
    public static final HitLocationTableDto DEFAULT_TABLE =
            new HitLocationTableDto(null, HitPointsDto.DEFAULT_TABLE, HitRoll.only(DEFAULT_DIE), DEFAULTS,
                    DEFAULT_TOTAL_BOX);

    private final HitLocationTableRepository tables;
    private final HitLocationRepository locations;
    private final GameSessionRepository sessions;
    private final CharacterSheets characterSheets;

    public HitLocations(HitLocationTableRepository tables, HitLocationRepository locations,
                        GameSessionRepository sessions, CharacterSheets characterSheets) {
        this.characterSheets = characterSheets;
        this.tables = tables;
        this.locations = locations;
        this.sessions = sessions;
    }

    /** Gives a new campaign the default hit location table. */
    public void addDefaults(UUID sessionId) {
        addAll(sessionId, List.of(DEFAULT_TABLE));
    }

    /** Adds hit location tables to a new (e.g. imported) campaign, after checking them. */
    public void addAll(UUID sessionId, List<HitLocationTableDto> list) {
        validate(list);
        for (int t = 0; t < list.size(); t++) {
            HitLocationTableDto dto = list.get(t);
            HitLocationTable table = tables.save(table(sessionId, dto, null, t));
            locations.saveAll(locations(sessionId, table.getId(), dto.locations(), List.of(), new HashSet<>()));
        }
    }

    /**
     * What {@link #addTables} did: for the GM, the names of the tables added and of those left out as the campaign was
     * full, with the settings as stored after ({@code result}); for the campaign, the settings as stored when anything
     * was added ({@code event}), else null, as nothing changed.
     */
    public record Added(AddedHitLocationTablesDto result, BoardEvent event) {
    }

    /**
     * Copies hit location tables into the campaign (GM), as a table project's library of bodies gives them, and only
     * ever adds: each table whose name the campaign lacks (ignoring case and the spaces around it) goes after its
     * tables, with its rolls, boxes, and locations with their numbers (a table's id is not read: the copy is a new
     * table). A table whose name the campaign has already is left out and changes nothing, and so is a name the list
     * gives again (the first wins). Once the campaign has {@value #MAX_TABLES} tables, the rest are left out as full.
     * Each table added is checked as {@link #update} checks the tables, and an invalid one refuses them all; a table
     * left out is not checked beyond its name.
     * <p>
     * Adding tables at the end changes no sheet, so the sheets are not matched again (as {@link #updateWithSheets}
     * does): a sheet names its table by id, which no new table has, and the first table, that of the sheets without
     * one of their own, stays first.
     */
    public @NonNull Added addTables(ParticipantPrincipal actor, UUID sessionId, List<HitLocationTableDto> list) {
        Authorization.requireGm(actor, sessionId);
        if (list == null) {
            throw Errors.badRequest("Hit location tables are required");
        }
        List<HitLocationTable> existing = tables.findBySessionIdOrderBySortOrder(sessionId);
        Set<String> names = existing.stream().map(t -> key(t.getName()))
                .collect(Collectors.toCollection(HashSet::new));
        List<HitLocationTableDto> adding = new ArrayList<>();
        List<String> full = new ArrayList<>();
        for (HitLocationTableDto dto : list) {
            String name = ListNoun.TABLE.checked(dto == null ? null : dto.name(), MAX_NAME, null);
            if (!names.add(key(name))) {
                continue;
            }
            if (existing.size() + adding.size() < MAX_TABLES) {
                adding.add(dto);
            } else {
                full.add(name);
            }
        }
        validate(adding);

        GameSession session = sessions.require(sessionId);
        List<HitLocationTable> allTables = new ArrayList<>(existing);
        List<HitLocation> allLocations = new ArrayList<>(locations.findBySessionIdOrderBySortOrder(sessionId));
        int next = existing.stream().mapToInt(HitLocationTable::getSortOrder).max().orElse(-1) + 1;
        for (HitLocationTableDto dto : adding) {
            HitLocationTable table = tables.save(table(sessionId, dto, null, next++));
            allTables.add(table);
            allLocations.addAll(locations.saveAll(locations(sessionId, table.getId(), dto.locations(), List.of(),
                    new HashSet<>())));
        }
        HitPointsDto stored = dto(session, allTables, allLocations);
        List<String> added = allTables.subList(existing.size(), allTables.size()).stream()
                .map(HitLocationTable::getName).toList();
        return new Added(new AddedHitLocationTablesDto(added, List.copyOf(full), stored),
                added.isEmpty() ? null : BoardEvent.hitPointsChanged(stored));
    }

    @Transactional(readOnly = true)
    public HitPointsDto get(UUID sessionId) {
        return dto(sessions.require(sessionId), tables.findBySessionIdOrderBySortOrder(sessionId),
                locations.findBySessionIdOrderBySortOrder(sessionId));
    }

    /** The settings of the campaign with these tables, in their order, each with its own of these locations. */
    private static HitPointsDto dto(GameSession session, List<HitLocationTable> tables, List<HitLocation> locations) {
        Map<UUID, List<HitLocation>> byTable = locations.stream()
                .collect(Collectors.groupingBy(HitLocation::getTableId));
        return dto(session, tables.stream()
                .map(t -> dto(t, byTable.getOrDefault(t.getId(), List.of())))
                .toList());
    }

    /**
     * As {@link #update(ParticipantPrincipal, UUID, HitPointsDto)}, with what follows from it in the same transaction:
     * every sheet matched to the settings again, and the wounds put on the tokens again (see
     * {@link CharacterSheets#refreshSheetsAndWounds}).
     */
    public RulesUpdate updateWithSheets(ParticipantPrincipal actor, UUID sessionId, HitPointsDto request) {
        BoardEvent event = update(actor, sessionId, request);
        CharacterSheets.Refreshed refreshed = characterSheets.refreshSheetsAndWounds(sessionId);
        return RulesUpdate.withWounds(event, refreshed.sheets(), refreshed.wounds());
    }

    /**
     * Replaces the campaign's hit point settings (GM) and returns them as stored. Sheets on a removed table go over to
     * the first one.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, HitPointsDto request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null || request.tables() == null) {
            throw Errors.badRequest("Hit location tables are required");
        }
        List<HitLocationTableDto> list = request.tables();
        validate(list);
        boolean anyLocation = list.stream().anyMatch(t -> !t.locations().isEmpty());
        if (request.enabled() && !request.totalHpUsed() && (!request.hitLocationsUsed() || !anyLocation)) {
            throw Errors.badRequest("Hit points need Total HP or at least one hit location");
        }
        GameSession session = sessions.require(sessionId);
        session.setRules(session.getRules().withHitPointsEnabled(request.enabled())
                .withTotalHpUsed(request.totalHpUsed()).withHitLocationsUsed(request.hitLocationsUsed())
                .withLocationsReduceTotal(request.locationsReduceTotal()).withArmorEnabled(request.armorEnabled())
                .withHitRollsInLog(request.hitRollsInLog()));
        sessions.save(session);

        Saved saved = replaceTables(sessionId, list);
        return BoardEvent.hitPointsChanged(dto(session, saved.tables(), saved.locations()));
    }

    /** The campaign's tables and their locations as saved, in the order of the list. */
    private record Saved(List<HitLocationTable> tables, List<HitLocation> locations) {
    }

    /**
     * Puts the list's tables and locations in place of the campaign's: the stored ones it names (see
     * {@link #matchTables}) are changed to it, the others deleted, and new ones made.
     */
    private @NonNull Saved replaceTables(UUID sessionId, List<HitLocationTableDto> list) {
        List<HitLocationTable> existingTables = tables.findBySessionIdOrderBySortOrder(sessionId);
        List<HitLocationTable> matched = matchTables(list, existingTables);
        Map<UUID, List<HitLocation>> existingLocations = locations.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.groupingBy(HitLocation::getTableId));
        Set<UUID> keptLocations = new HashSet<>();
        List<HitLocationTable> savedTables = new ArrayList<>();
        List<HitLocation> savedLocations = new ArrayList<>();
        for (int t = 0; t < list.size(); t++) {
            HitLocationTableDto dto = list.get(t);
            HitLocationTable table = table(sessionId, dto, matched.get(t), t);
            savedTables.add(table);
            savedLocations.addAll(locations(sessionId, table.getId(), dto.locations(),
                    existingLocations.getOrDefault(table.getId(), List.of()), keptLocations));
        }
        Set<UUID> keptTables = matched.stream().filter(Objects::nonNull).map(HitLocationTable::getId)
                .collect(Collectors.toSet());
        Set<UUID> removedLocations = existingLocations.values().stream().flatMap(List::stream)
                .map(HitLocation::getId).filter(id -> !keptLocations.contains(id)).collect(Collectors.toSet());
        locations.deleteAllById(removedLocations);
        tables.deleteAllById(existingTables.stream().map(HitLocationTable::getId)
                .filter(id -> !keptTables.contains(id)).toList());
        tables.saveAll(savedTables);
        locations.saveAll(savedLocations);
        return new Saved(savedTables, savedLocations);
    }

    /** The table at {@code index} of the list: the stored one it names changed to it, or a new one when none. */
    private static HitLocationTable table(UUID sessionId, HitLocationTableDto dto, @Nullable HitLocationTable stored,
                                          int index) {
        List<HitRoll> rolls = checkedRolls(dto.rolls());
        HitLocationTable table = stored != null ? stored
                : new HitLocationTable(sessionId, dto.name().trim(), rolls, index);
        table.setName(dto.name().trim());
        table.setRolls(rolls);
        table.setSortOrder(index);
        table.setTotalBox(dto.totalBox());
        table.setRollBox(dto.rollBox());
        return table;
    }

    /**
     * The locations of a table as the list has them: the stored ones it names (by id) changed to it, and new ones.
     * {@code kept} gets the ids of the stored ones; an id given twice, or one not of the table, is rejected.
     */
    private static List<HitLocation> locations(UUID sessionId, UUID tableId, List<HitLocationDto> list,
                                                List<HitLocation> stored, Set<UUID> kept) {
        Map<UUID, HitLocation> existing = stored.stream()
                .collect(Collectors.toMap(HitLocation::getId, Function.identity()));
        int[] numbers = numbers(list, existing);
        List<HitLocation> result = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            HitLocationDto l = list.get(i);
            HitLocation location;
            if (l.id() == null) {
                location = new HitLocation(sessionId, tableId, numbers[i], l.name().trim(), ranges(l), i);
            } else {
                location = existing.get(l.id());
                if (!kept.add(l.id())) {
                    throw Errors.badRequest("Unknown hit location");
                }
                location.setName(l.name().trim());
                location.setRolls(ranges(l));
                location.setSortOrder(i);
            }
            location.setBox(l.box());
            result.add(location);
        }
        return result;
    }

    /** The location's range of each hit roll, as sent: null where a roll never hits it. */
    @SuppressWarnings("Java9CollectionFactory")
    private static @NonNull List<@Nullable RollRange> ranges(HitLocationDto location) {
        // Not List.copyOf, which refuses nulls.
        return Collections.unmodifiableList(new ArrayList<>(location.rolls()));
    }

    /**
     * The stored table each table of the list is: the one with its id, else the one with its name (ignoring case) that
     * no other table of the list is, else none (a new table). Rejects unknown ids and ids given twice.
     */
    private static List<HitLocationTable> matchTables(List<HitLocationTableDto> list, List<HitLocationTable> existing) {
        Map<UUID, HitLocationTable> byId = existing.stream()
                .collect(Collectors.toMap(HitLocationTable::getId, Function.identity()));
        Set<UUID> taken = new HashSet<>();
        for (HitLocationTableDto dto : list) {
            if (dto.id() != null && (!byId.containsKey(dto.id()) || !taken.add(dto.id()))) {
                throw Errors.badRequest("Unknown hit location table");
            }
        }
        Map<String, HitLocationTable> byName = new HashMap<>();
        existing.stream().filter(t -> !taken.contains(t.getId()))
                .forEach(t -> byName.putIfAbsent(key(t.getName()), t));
        List<HitLocationTable> matched = new ArrayList<>();
        for (HitLocationTableDto dto : list) {
            matched.add(dto.id() != null ? byId.get(dto.id()) : byName.remove(key(dto.name())));
        }
        return matched;
    }

    private static @NonNull HitPointsDto dto(GameSession session, List<HitLocationTableDto> tables) {
        CampaignRules rules = session.getRules();
        return new HitPointsDto(rules.hitPointsEnabled(), rules.totalHpUsed(), rules.hitLocationsUsed(),
                tables, rules.locationsReduceTotal(), rules.armorEnabled(), rules.hitRollsInLog());
    }

    private static @NonNull HitLocationTableDto dto(HitLocationTable table, List<HitLocation> rows) {
        return new HitLocationTableDto(table.getId(), table.getName(), table.getRolls(),
                rows.stream().sorted(Comparator.comparingInt(HitLocation::getSortOrder)).map(HitLocationDto::from)
                        .toList(),
                table.getTotalBox(), table.getRollBox());
    }

    /**
     * The number of each location of the list: its own for an existing one (by id), else the one asked for, else the
     * next after every number in use or asked for. Rejects unknown ids, numbers off 1..999 and numbers used twice.
     */
    private static int[] numbers(List<HitLocationDto> list, Map<UUID, HitLocation> existing) {
        int[] numbers = new int[list.size()];
        Set<Integer> taken = new HashSet<>();
        int highest = existing.values().stream().mapToInt(HitLocation::getNumber).max().orElse(0);
        for (int i = 0; i < list.size(); i++) {
            HitLocationDto l = list.get(i);
            if (l.id() != null) {
                HitLocation location = existing.get(l.id());
                if (location == null) {
                    throw Errors.badRequest("Unknown hit location");
                }
                numbers[i] = location.getNumber();
            } else if (l.number() != null) {
                if (l.number() < 1 || l.number() > MAX_NUMBER) {
                    throw Errors.badRequest("Hit location numbers must be from 1 to " + MAX_NUMBER);
                }
                numbers[i] = l.number();
            } else {
                continue;
            }
            if (!taken.add(numbers[i])) {
                throw Errors.badRequest("Two hit locations have number " + numbers[i]);
            }
            highest = Math.max(highest, numbers[i]);
        }
        for (int i = 0; i < list.size(); i++) {
            if (numbers[i] == 0) {
                numbers[i] = ++highest;
            }
        }
        return numbers;
    }

    public static void checkDie(int die) {
        if (die < MIN_DIE || die > MAX_DIE) {
            throw Errors.badRequest("The hit die must have from " + MIN_DIE + " to " + MAX_DIE + " sides");
        }
    }

    /**
     * The box of the roll button, when it has one, inside the grid and not on top of a hit location's box or that of
     * Total HP.
     */
    private static void checkRollBox(@Nullable Box box, @Nullable Box totalBox, List<HitLocationDto> list) {
        checkExtraBox(box, "the roll button", list);
        if (box != null && totalBox != null && box.overlaps(totalBox)) {
            throw Errors.badRequest("The boxes of Total HP and the roll button overlap");
        }
    }

    /**
     * The box of something in the figure besides the locations (Total HP, the roll button), when it has one: inside
     * the grid and not on top of a hit location's box.
     */
    private static void checkExtraBox(@Nullable Box box, String name, List<HitLocationDto> list) {
        if (box == null) {
            return;
        }
        checkBox(box, name);
        for (HitLocationDto l : list) {
            if (l.box() != null && l.box().overlaps(box)) {
                throw Errors.badRequest("The boxes of " + name + " and " + l.name().trim() + " overlap");
            }
        }
    }

    private static void checkBox(@Nullable Box box, String name) {
        if (box == null) {
            return;
        }
        if (!box.onHalfCells()) {
            throw Errors.badRequest("The box of " + name + " must snap to half cells");
        }
        if (box.x() < 0 || box.y() < 0 || box.w() < 1 || box.h() < 1
                || box.x() + box.w() > GRID_COLUMNS || box.y() + box.h() > GRID_ROWS) {
            throw Errors.badRequest("The box of " + name + " must be inside the " + GRID_COLUMNS + " by "
                    + GRID_ROWS + " grid");
        }
    }

    /** Table names present and unique (ignoring case), and each table's die, locations and boxes valid. */
    private static void validate(List<HitLocationTableDto> list) {
        if (list.size() > MAX_TABLES) {
            throw Errors.badRequest("A campaign can have at most " + MAX_TABLES + " hit location tables");
        }
        Set<String> names = new HashSet<>();
        for (HitLocationTableDto table : list) {
            String name = ListNoun.TABLE.checked(table == null ? null : table.name(), MAX_NAME, names);
            if (table.locations() == null) {
                throw Errors.badRequest("The hit locations of " + name + " are required");
            }
            validate(checkedRolls(table.rolls()), table.locations());
            checkExtraBox(table.totalBox(), "Total HP", table.locations());
            checkRollBox(table.rollBox(), table.totalBox(), table.locations());
        }
    }

    /**
     * The table's hit rolls with their names trimmed: at least one and at most {@value #MAX_ROLLS}, named, the names
     * unique ignoring case, each with a die of {@value #MIN_DIE} to {@value #MAX_DIE} sides.
     */
    private static @NonNull List<HitRoll> checkedRolls(List<HitRoll> rolls) {
        if (rolls == null || rolls.isEmpty()) {
            throw Errors.badRequest("A hit location table needs a hit roll");
        }
        if (rolls.size() > MAX_ROLLS) {
            throw Errors.badRequest("A hit location table can have at most " + MAX_ROLLS + " hit rolls");
        }
        Set<String> names = new HashSet<>();
        List<HitRoll> checked = new ArrayList<>();
        for (HitRoll roll : rolls) {
            String name = ListNoun.ROLL.checked(roll == null ? null : roll.name(), MAX_NAME, names);
            checkDie(roll.die());
            checked.add(new HitRoll(name, roll.die()));
        }
        return List.copyOf(checked);
    }

    /**
     * Names present and unique; for each hit roll, a range on its die or none (a location that roll never hits), and
     * no roll hitting two locations (rolls may hit none); boxes inside the grid and not on top of each other.
     */
    private static void validate(List<HitRoll> rolls, List<HitLocationDto> list) {
        if (list.size() > MAX_LOCATIONS) {
            throw Errors.badRequest("A table can have at most " + MAX_LOCATIONS + " hit locations");
        }
        Set<String> names = new HashSet<>();
        for (HitLocationDto l : list) {
            String name = ListNoun.LOCATION.checked(l == null ? null : l.name(), MAX_NAME, names);
            if (l.rolls() == null || l.rolls().size() != rolls.size()) {
                throw Errors.badRequest(name + " needs a range, or none, of each hit roll");
            }
            for (int r = 0; r < rolls.size(); r++) {
                RollRange range = l.rolls().get(r);
                int die = rolls.get(r).die();
                if (range != null && (range.from() < 1 || range.to() > die || range.from() > range.to())) {
                    throw Errors.badRequest(of(rolls, r) + "The rolls of " + name + " must be from 1 to " + die
                            + ", lowest first");
                }
            }
            checkBox(l.box(), name);
        }
        for (int i = 0; i < list.size(); i++) {
            for (int j = i + 1; j < list.size(); j++) {
                if (list.get(i).overlaps(list.get(j))) {
                    throw Errors.badRequest("The boxes of " + list.get(i).name().trim() + " and "
                            + list.get(j).name().trim() + " overlap");
                }
            }
        }
        for (int r = 0; r < rolls.size(); r++) {
            int roll = r;
            List<HitLocationDto> byRoll = list.stream().filter(l -> l.rolls().get(roll) != null)
                    .sorted(Comparator.comparingInt(l -> l.rolls().get(roll).from())).toList();
            for (int i = 1; i < byRoll.size(); i++) {
                HitLocationDto before = byRoll.get(i - 1);
                HitLocationDto after = byRoll.get(i);
                if (after.rolls().get(roll).from() <= before.rolls().get(roll).to()) {
                    throw Errors.badRequest(of(rolls, roll) + before.name().trim() + " and " + after.name().trim()
                            + " share rolls");
                }
            }
        }
    }

    /** What a message about one of the table's hit rolls starts with: the roll's name, when the table has several. */
    private static @NonNull String of(List<HitRoll> rolls, int roll) {
        return rolls.size() > 1 ? rolls.get(roll).name() + ": " : "";
    }
}
