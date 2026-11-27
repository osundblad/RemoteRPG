package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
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
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The campaign's hit point settings: whether they are tracked, whether there is Total HP, and the hit location tables
 * (humanoid, four-legged animal, ...), each with hit locations hit by a range of rolls of the table's die (RuneQuest
 * style). A new campaign gets a humanoid table on a d20; removing every location leaves only Total HP (D&D style).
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
            new HitLocationDto(null, "Right leg", 1, 3, new Box(2, 6, 2, 3)),
            new HitLocationDto(null, "Left leg", 4, 6, new Box(4, 6, 2, 3)),
            new HitLocationDto(null, "Abdomen", 7, 9, new Box(2, 4, 4, 2)),
            new HitLocationDto(null, "Chest", 10, 12, new Box(2, 2, 4, 2)),
            new HitLocationDto(null, "Right arm", 13, 15, new Box(0, 2, 2, 4)),
            new HitLocationDto(null, "Left arm", 16, 18, new Box(6, 2, 2, 4)),
            new HitLocationDto(null, "Head", 19, 20, new Box(3, 0, 2, 2)));
    /** Where Total HP sits beside the default humanoid: the top left corner, clear of the head and the arm. */
    public static final Box DEFAULT_TOTAL_BOX = new Box(0, 0, 2, 2);
    /** The single table of a new campaign. */
    public static final HitLocationTableDto DEFAULT_TABLE =
            new HitLocationTableDto(null, HitPointsDto.DEFAULT_TABLE, DEFAULT_DIE, DEFAULTS, DEFAULT_TOTAL_BOX);

    private final HitLocationTableRepository tables;
    private final HitLocationRepository locations;
    private final GameSessionRepository sessions;
    private final CharacterSheets characterSheets;

    /**
     * Saved hit point settings and what follows from them: the event for everybody, every sheet matched to them again,
     * and the tokens with their wounds put on again.
     */
    public record Update(BoardEvent event, List<CharacterSheets.Change> sheets, List<BoardEvent> wounds) {
    }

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
            HitLocationTable table = new HitLocationTable(sessionId, dto.name().trim(), dto.die(), t);
            table.setTotalBox(dto.totalBox() == null ? null : dto.totalBox().toArray());
            table.setRollBox(dto.rollBox() == null ? null : dto.rollBox().toArray());
            tables.save(table);
            List<HitLocationDto> rows = dto.locations();
            int[] numbers = numbers(rows, Map.of());
            for (int i = 0; i < rows.size(); i++) {
                HitLocationDto l = rows.get(i);
                HitLocation location = new HitLocation(sessionId, table.getId(), numbers[i], l.name().trim(),
                        l.rollFrom(), l.rollTo(), i);
                location.setBox(l.box() == null ? null : l.box().toArray());
                locations.save(location);
            }
        }
    }

    @Transactional(readOnly = true)
    public HitPointsDto get(UUID sessionId) {
        GameSession session = session(sessionId);
        Map<UUID, List<HitLocation>> byTable = locations.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.groupingBy(HitLocation::getTableId));
        return dto(session, tables.findBySessionIdOrderBySortOrder(sessionId).stream()
                .map(t -> dto(t, byTable.getOrDefault(t.getId(), List.of())))
                .toList());
    }

    /**
     * As {@link #update(ParticipantPrincipal, UUID, HitPointsDto)}, with what follows from it in the same transaction:
     * every sheet matched to the settings again, and the wounds put on the tokens again.
     */
    public Update updateWithSheets(ParticipantPrincipal actor, UUID sessionId, HitPointsDto request) {
        BoardEvent event = update(actor, sessionId, request);
        return new Update(event, characterSheets.refreshSheets(sessionId), characterSheets.refreshWounds(sessionId));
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
        GameSession session = sessions.findForUpdate(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        session.setRules(session.getRules().withHitPointsEnabled(request.enabled())
                .withTotalHpUsed(request.totalHpUsed()).withHitLocationsUsed(request.hitLocationsUsed())
                .withLocationsReduceTotal(request.locationsReduceTotal()).withArmorEnabled(request.armorEnabled())
                .withHitRollsInLog(request.hitRollsInLog()));
        sessions.save(session);

        List<HitLocationTable> existingTables = tables.findBySessionIdOrderBySortOrder(sessionId);
        List<HitLocationTable> matched = matchTables(list, existingTables);
        Map<UUID, List<HitLocation>> existingLocations = locations.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.groupingBy(HitLocation::getTableId));
        Set<UUID> keptTables = new HashSet<>();
        Set<UUID> keptLocations = new HashSet<>();
        List<HitLocationTable> savedTables = new ArrayList<>();
        List<HitLocation> savedLocations = new ArrayList<>();
        for (int t = 0; t < list.size(); t++) {
            HitLocationTableDto dto = list.get(t);
            HitLocationTable table = matched.get(t);
            if (table == null) {
                table = new HitLocationTable(sessionId, dto.name().trim(), dto.die(), t);
            } else {
                keptTables.add(table.getId());
                table.setName(dto.name().trim());
                table.setDie(dto.die());
                table.setSortOrder(t);
            }
            table.setTotalBox(dto.totalBox() == null ? null : dto.totalBox().toArray());
            table.setRollBox(dto.rollBox() == null ? null : dto.rollBox().toArray());
            savedTables.add(table);

            Map<UUID, HitLocation> existing = existingLocations.getOrDefault(table.getId(), List.of()).stream()
                    .collect(Collectors.toMap(HitLocation::getId, Function.identity()));
            List<HitLocationDto> rows = dto.locations();
            int[] numbers = numbers(rows, existing);
            for (int i = 0; i < rows.size(); i++) {
                HitLocationDto l = rows.get(i);
                HitLocation location;
                if (l.id() == null) {
                    location = new HitLocation(sessionId, table.getId(), numbers[i], l.name().trim(), l.rollFrom(),
                            l.rollTo(), i);
                } else {
                    location = existing.get(l.id());
                    if (!keptLocations.add(l.id())) {
                        throw Errors.badRequest("Unknown hit location");
                    }
                    location.setName(l.name().trim());
                    location.setRollFrom(l.rollFrom());
                    location.setRollTo(l.rollTo());
                    location.setSortOrder(i);
                }
                location.setBox(l.box() == null ? null : l.box().toArray());
                savedLocations.add(location);
            }
        }
        Set<UUID> removedLocations = existingLocations.values().stream().flatMap(List::stream)
                .map(HitLocation::getId).filter(id -> !keptLocations.contains(id)).collect(Collectors.toSet());
        locations.deleteAllById(removedLocations);
        tables.deleteAllById(existingTables.stream().map(HitLocationTable::getId)
                .filter(id -> !keptTables.contains(id)).toList());
        tables.saveAll(savedTables);
        locations.saveAll(savedLocations);

        Map<UUID, List<HitLocation>> byTable = savedLocations.stream()
                .collect(Collectors.groupingBy(HitLocation::getTableId));
        return BoardEvent.hitPointsChanged(dto(session, savedTables.stream()
                .map(t -> dto(t, byTable.getOrDefault(t.getId(), List.of())))
                .toList()));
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

    private static HitPointsDto dto(GameSession session, List<HitLocationTableDto> tables) {
        CampaignRules rules = session.getRules();
        return new HitPointsDto(rules.hitPointsEnabled(), rules.totalHpUsed(), rules.hitLocationsUsed(),
                tables, rules.locationsReduceTotal(), rules.armorEnabled(), rules.hitRollsInLog());
    }

    private static HitLocationTableDto dto(HitLocationTable table, List<HitLocation> rows) {
        return new HitLocationTableDto(table.getId(), table.getName(), table.getDie(),
                rows.stream().sorted(Comparator.comparingInt(HitLocation::getSortOrder)).map(HitLocationDto::from)
                        .toList(),
                Box.of(table.getTotalBox()), Box.of(table.getRollBox()));
    }

    private GameSession session(UUID sessionId) {
        return sessions.findById(sessionId).orElseThrow(() -> Errors.notFound("Session not found"));
    }

    private static String key(String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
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

    /** The box of Total HP, when it has one, inside the grid and not on top of a hit location's box. */
    private static void checkTotalBox(Box box, List<HitLocationDto> list) {
        checkExtraBox(box, "Total HP", list);
    }

    /**
     * The box of the roll button, when it has one, inside the grid and not on top of a hit location's box or that of
     * Total HP.
     */
    private static void checkRollBox(Box box, Box totalBox, List<HitLocationDto> list) {
        checkExtraBox(box, "the roll button", list);
        if (box != null && totalBox != null && box.overlaps(totalBox)) {
            throw Errors.badRequest("The boxes of Total HP and the roll button overlap");
        }
    }

    private static void checkExtraBox(Box box, String name, List<HitLocationDto> list) {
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

    private static void checkBox(Box box, String name) {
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
            if (table == null || table.name() == null || table.name().isBlank()) {
                throw Errors.badRequest("Every hit location table needs a name");
            }
            String name = table.name().trim();
            if (name.length() > MAX_NAME) {
                throw Errors.badRequest("Hit location table names can be at most " + MAX_NAME + " characters");
            }
            if (!names.add(key(name))) {
                throw Errors.badRequest("There are two hit location tables called " + name);
            }
            if (table.locations() == null) {
                throw Errors.badRequest("The hit locations of " + name + " are required");
            }
            validate(table.die(), table.locations());
            checkTotalBox(table.totalBox(), table.locations());
            checkRollBox(table.rollBox(), table.totalBox(), table.locations());
        }
    }

    /**
     * Names present and unique, rolls on the die, and no roll hitting two locations (rolls may hit none); boxes inside
     * the grid and not on top of each other.
     */
    private static void validate(int die, List<HitLocationDto> list) {
        checkDie(die);
        if (list.size() > MAX_LOCATIONS) {
            throw Errors.badRequest("A table can have at most " + MAX_LOCATIONS + " hit locations");
        }
        Set<String> names = new HashSet<>();
        for (HitLocationDto l : list) {
            if (l == null || l.name() == null || l.name().isBlank()) {
                throw Errors.badRequest("Every hit location needs a name");
            }
            String name = l.name().trim();
            if (name.length() > MAX_NAME) {
                throw Errors.badRequest("Hit location names can be at most " + MAX_NAME + " characters");
            }
            if (!names.add(key(name))) {
                throw Errors.badRequest("There are two hit locations called " + name);
            }
            if (l.rollFrom() < 1 || l.rollTo() > die || l.rollFrom() > l.rollTo()) {
                throw Errors.badRequest("The rolls of " + name + " must be from 1 to " + die + ", lowest first");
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
        List<HitLocationDto> byRoll = list.stream().sorted(Comparator.comparingInt(HitLocationDto::rollFrom)).toList();
        for (int i = 1; i < byRoll.size(); i++) {
            HitLocationDto before = byRoll.get(i - 1);
            HitLocationDto after = byRoll.get(i);
            if (after.rollFrom() <= before.rollTo()) {
                throw Errors.badRequest(before.name().trim() + " and " + after.name().trim() + " share rolls");
            }
        }
    }
}
