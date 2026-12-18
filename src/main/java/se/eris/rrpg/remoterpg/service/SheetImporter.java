package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.LocationHp;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.StatValue;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Puts a sheet file's values on a character sheet, matched to the campaign's stats and hit locations, and checks what
 * a sheet file may hold. Nothing here reads or saves anything: the campaign comes in as a {@link SheetCampaign}.
 */
public final class SheetImporter {

    public static final int MAX_VALUE = 999;
    private static final JsonMapper JSON = JsonMapper.builder().build();
    public static final int MIN_CURRENT_HP = -999;
    public static final int MAX_SKILLS = 100;
    public static final int MAX_SKILL_NAME = 40;
    /**
     * The most entries a sheet file may give of any one kind (stats, skills, experience, gear, weapons, hit locations,
     * a piece of gear's changes), and the longest any of its names may be. Far beyond a real sheet; the file is kept
     * as it was given, to be matched again when the campaign's stats change, so it must not be of any size.
     */
    static final int MAX_SHEET_ENTRIES = 300;
    static final int MAX_SHEET_NAME = 100;
    /**
     * The most characters a sheet file's kept copy may have (see {@link #remember}): many times a real sheet's, which
     * is a few KB, as every copy in the campaign is parsed again when its stats change.
     */
    static final int MAX_SOURCE = 256 * 1024;
    /** As a token's description is kept (BoardValidation#description), with room for spaces trimmed off. */
    private static final int MAX_SHEET_DESCRIPTION = 4000;

    private SheetImporter() {
    }

    /**
     * As {@link #apply(SheetCampaign, CharacterSheet, SheetInput, boolean, Map)}, the stats keeping their modifiers.
     */
    static void apply(SheetCampaign campaign, CharacterSheet sheet, SheetInput input, boolean gm) {
        apply(campaign, sheet, input, gm, null);
    }

    /**
     * Puts the sheet file's values on a sheet, keeping current HP (capped at the new max). What cannot be used is left
     * out: names the campaign does not have, values that are missing or not from 0 to 999, and repeated names.
     * Experience is set for the skills the file gives it for (0 up), and is 0 for the others. Held experience is too,
     * when the GM gives it; otherwise the skills keep what they held. Stats keep their modifiers, unless
     * {@code modifiers} (by abbreviation) gives others, limited so the modified stat stays from 0 to the max value.
     * The campaign's stats and hit locations are those of {@code campaign}; nothing is read or saved here.
     */
    static void apply(SheetCampaign campaign, CharacterSheet sheet, SheetInput input, boolean gm,
                      Map<String, Integer> modifiers) {
        if (input == null) {
            throw Errors.badRequest("The sheet is required");
        }
        requireSize(input);
        Map<String, CampaignStat> statsByKey = campaign.stats().stream()
                .collect(Collectors.toMap(s -> key(s.getAbbreviation()), Function.identity()));
        List<StatValue> statValues = statValues(sheet, input, statsByKey, modifiers);
        List<SkillValue> skillValues = skillValues(sheet, input, gm);
        SheetInput.Hp hp = input.hp();
        Integer totalMax = hp != null && valid(hp.total()) ? hp.total() : null;
        List<LocationHp> locationValues = locationValues(campaign, sheet, hp);
        int totalAp = hp != null && valid(hp.ap()) ? hp.ap() : 0;
        List<SheetGear> gear = gear(sheet, input, statsByKey);

        sheet.getStats().clear();
        sheet.getStats().addAll(statValues);
        sheet.setSkills(List.copyOf(skillValues));
        sheet.getLocations().clear();
        sheet.getLocations().addAll(locationValues);
        sheet.setTotalAp(totalAp);
        if (gear != null) {
            sheet.setGear(gear);
        }
        if (input.fields() != null) {
            sheet.setData(sheet.getData().withFields(SheetFields.kept(input.fields(), campaign.fields())));
        }
        if (input.resources() != null || input.resourceMax() != null) {
            sheet.setResources(resources(campaign.rules(), sheet, input));
        }
        Integer oldTotal = sheet.getTotalHpCurrent();
        sheet.setTotalHpMax(totalMax);
        sheet.setTotalHpCurrent(totalMax == null ? null : oldTotal == null ? totalMax : Math.min(oldTotal, totalMax));
    }

    /**
     * The file's stat values for the campaign's stats (by abbreviation), each keeping its modifier, or taking the one
     * {@code modifiers} gives, limited so the modified stat stays from 0 to the max value.
     */
    private static List<StatValue> statValues(CharacterSheet sheet, SheetInput input,
                                              Map<String, CampaignStat> statsByKey,
                                              @Nullable Map<String, Integer> modifiers) {
        Map<UUID, Integer> oldModifiers = new HashMap<>();
        sheet.getStats().forEach(s -> oldModifiers.put(s.getStatId(), s.getModifier()));
        if (modifiers != null) {
            modifiers.forEach((abbreviation, modifier) -> {
                CampaignStat stat = statsByKey.get(key(abbreviation));
                if (stat != null && modifier != null) {
                    oldModifiers.put(stat.getId(), modifier);
                }
            });
        }
        Set<UUID> seenStats = new HashSet<>();
        List<StatValue> statValues = new ArrayList<>();
        if (input.stats() != null) {
            for (var e : input.stats().entrySet()) {
                CampaignStat stat = statsByKey.get(key(e.getKey()));
                if (stat != null && valid(e.getValue()) && seenStats.add(stat.getId())) {
                    int value = e.getValue();
                    int modifier = oldModifiers.getOrDefault(stat.getId(), 0);
                    modifier = Math.clamp(modifier, -value, MAX_VALUE - value);
                    statValues.add(new StatValue(stat.getId(), value, modifier));
                }
            }
        }
        return statValues;
    }

    /**
     * The file's skills, with their experience (0 for those the file gives none), and the experience they hold: the
     * file's when the GM gives it, else what the sheet's skills held.
     */
    private static List<SkillValue> skillValues(CharacterSheet sheet, SheetInput input, boolean gm) {
        Map<String, Integer> experience = new HashMap<>();
        if (input.experience() != null) {
            input.experience().forEach((name, value) -> {
                if (value != null && value >= 0) {
                    experience.putIfAbsent(key(name), value);
                }
            });
        }
        Map<String, Integer> held = new HashMap<>();
        if (gm && input.heldExperience() != null) {
            input.heldExperience().forEach((name, value) -> {
                if (value != null && value >= 0) {
                    held.putIfAbsent(key(name), value);
                }
            });
        } else {
            sheet.getSkills().forEach(s -> held.putIfAbsent(key(s.name()), s.heldExperience()));
        }
        List<SkillValue> skillValues = new ArrayList<>();
        if (input.skills() != null) {
            Set<String> names = new HashSet<>();
            for (var e : input.skills().entrySet()) {
                String name = e.getKey() == null ? "" : e.getKey().trim();
                if (skillValues.size() < MAX_SKILLS && !name.isEmpty() && name.length() <= MAX_SKILL_NAME
                        && valid(e.getValue()) && names.add(key(name))) {
                    skillValues.add(new SkillValue(name, e.getValue(), experience.getOrDefault(key(name), 0),
                            held.getOrDefault(key(name), 0)));
                }
            }
        }
        return skillValues;
    }

    /**
     * The sheet's hit locations with the file's max HP and armor of the locations of its table (which this sets on the
     * sheet), keeping the current HP within the new max; those of other tables stay.
     */
    private static List<LocationHp> locationValues(SheetCampaign campaign, CharacterSheet sheet,
                                                   SheetInput.@Nullable Hp hp) {
        SheetCampaign.Tables campaignTables = campaign.tables();
        HitLocationTable named = hp == null ? null : campaignTables.named(hp.table());
        sheet.setHitLocationTableId(named == null ? null : named.getId());
        HitLocationTable table = campaignTables.of(sheet);
        SheetCampaign.LocationKeys locationKeys = campaignTables.keys(table);
        Set<UUID> tableLocations = campaignTables.locationsOf(table).stream().map(HitLocation::getId)
                .collect(Collectors.toSet());
        Map<UUID, Integer> oldCurrent = sheet.getLocations().stream()
                .collect(Collectors.toMap(LocationHp::getLocationId, LocationHp::getCurrentHp));
        Map<UUID, Integer> locationAp = new HashMap<>();
        if (hp != null && hp.locationAp() != null) {
            hp.locationAp().forEach((fileKey, ap) -> {
                HitLocation location = locationKeys.find(fileKey);
                if (location != null && valid(ap)) {
                    locationAp.putIfAbsent(location.getId(), ap);
                }
            });
        }
        List<LocationHp> locationValues = sheet.getLocations().stream()
                .filter(l -> !tableLocations.contains(l.getLocationId()))
                .collect(Collectors.toCollection(ArrayList::new));
        Set<UUID> seenLocations = new HashSet<>();
        if (hp != null && hp.locations() != null) {
            for (var e : hp.locations().entrySet()) {
                HitLocation location = locationKeys.find(e.getKey());
                if (location != null && valid(e.getValue()) && seenLocations.add(location.getId())) {
                    int max = e.getValue();
                    Integer current = oldCurrent.get(location.getId());
                    LocationHp value = new LocationHp(location.getId(), max,
                            current == null ? max : Math.min(current, max));
                    value.setAp(locationAp.getOrDefault(location.getId(), 0));
                    locationValues.add(value);
                }
            }
        }
        return locationValues;
    }

    /**
     * The sheet's gear from the file's gear and weapons (a weapon keeping what it had of the one of its name), or null
     * when the file has neither; what the file leaves out of the two stays as it was.
     */
    private static @Nullable List<SheetGear> gear(CharacterSheet sheet, SheetInput input,
                                                  Map<String, CampaignStat> statsByKey) {
        if (input.gear() != null || input.weapons() != null) {
            Map<String, UUID> statIds = new HashMap<>();
            statsByKey.forEach((k, stat) -> statIds.put(k, stat.getId()));
            List<SheetGear> pieces = new ArrayList<>(input.gear() == null
                    ? sheet.getGear().stream().filter(g -> !g.hasWeaponStats()).toList()
                    : CampaignGears.fromFile(input.gear(), statIds, true).stream()
                            .map(g -> sheetGear(g, g.name(), null)).toList());
            if (input.weapons() == null) {
                pieces.addAll(sheet.getGear().stream().filter(SheetGear::hasWeaponStats).toList());
            } else {
                Map<String, SheetGear> before = new HashMap<>();
                sheet.getGear().stream().filter(SheetGear::hasWeaponStats)
                        .forEach(g -> before.putIfAbsent(key(g.name()), g));
                CampaignGears.fromFile(input.weapons(), statIds, true, true)
                        .forEach(g -> pieces.add(sheetGear(g, g.name(), before.get(key(g.name())))));
            }
            Set<String> names = new HashSet<>();
            return pieces.stream().filter(g -> names.add(key(g.name()))).limit(CampaignGears.MAX_GEAR).toList();
        }
        return null;
    }

    /**
     * Puts the stat values, max HP and armor points of the sheet's file on it again, so those the campaign had no stat
     * or hit location for then are used now, keeping current HP and stat modifiers. The skills, experience and gear
     * stay; gear and weapons from the file get their stat changes again.
     */
    static void rematch(SheetCampaign campaign, CharacterSheet sheet) {
        if (sheet.getSource() == null) {
            return;
        }
        SheetInput source = JSON.readValue(sheet.getSource(), SheetInput.class);
        Map<String, Integer> skills = new LinkedHashMap<>();
        Map<String, Integer> experience = new HashMap<>();
        sheet.getSkills().forEach(s -> {
            skills.put(s.name(), s.value());
            experience.put(s.name(), s.experience());
        });
        // the fields as last given, so a value comes back when its field or choice does; else those the sheet has,
        // so one whose field or choice is gone goes
        // (a copy kept before the sizes were checked may have more stats, hit locations or attributes, or longer
        // names, than a file may give now; those could never be kept, so they are left out rather than refused)
        Map<String, String> fields = source.fields() != null ? withinSize(source.fields()) : sheet.getData().fields();
        SheetInput.Hp hp = source.hp() == null ? null : new SheetInput.Hp(source.hp().total(),
                withinSize(source.hp().locations()), source.hp().ap(), withinSize(source.hp().locationAp()),
                source.hp().table() == null || source.hp().table().length() > MAX_SHEET_NAME ? null
                        : source.hp().table());
        apply(campaign, sheet, new SheetInput(withinSize(source.stats()), skills, hp, experience, null, null, null,
                null, fields), false);

        Map<String, UUID> statIds = new HashMap<>();
        campaign.stats().forEach(s -> statIds.put(key(s.getAbbreviation()), s.getId()));
        Map<String, SheetInput.Gear> gear = byName(source.gear());
        Map<String, SheetInput.Gear> weapons = byName(source.weapons());
        sheet.setGear(sheet.getGear().stream().map(piece -> {
            SheetInput.Gear entry = (piece.hasWeaponStats() ? weapons : gear).get(key(piece.name()));
            return entry == null ? piece
                    : CampaignGears.fromFile(List.of(entry), statIds, true, piece.hasWeaponStats()).stream()
                            .findFirst().map(g -> piece.withEffects(g.effects())).orElse(piece);
        }).toList());
    }

    /**
     * The sheet's resource values with those of the file: how much it has of each resource it names (0 to
     * {@link Resource#MOST}), and its own maximum of those where each character has one (null: it does not have it);
     * names the campaign has no resource for, and other values, are left out.
     */
    private static Map<UUID, ResourceValue> resources(CampaignRules rules, CharacterSheet sheet, SheetInput input) {
        Map<UUID, ResourceValue> values = new HashMap<>(sheet.getResources());
        if (input.resourceMax() != null) {
            input.resourceMax().forEach((name, max) -> SheetResources.named(rules, name)
                    .filter(Resource::ownMax).ifPresent(resource -> {
                        ResourceValue kept = values.get(resource.id());
                        Integer current = kept == null ? null : kept.current();
                        if (max == null) {
                            values.remove(resource.id());
                        } else if (valid(max)) {
                            values.put(resource.id(), new ResourceValue(current, max));
                        }
                    }));
        }
        if (input.resources() != null) {
            input.resources().forEach((name, current) -> SheetResources.named(rules, name)
                    .filter(_ -> valid(current)).ifPresent(resource -> {
                        ResourceValue kept = values.get(resource.id());
                        values.put(resource.id(), new ResourceValue(current, kept == null ? null : kept.max()));
                    }));
        }
        return values;
    }

    /**
     * Refuses a sheet file with more entries of a kind (attributes too), or longer names, than
     * {@link #MAX_SHEET_ENTRIES} and {@link #MAX_SHEET_NAME} allow.
     */
    static void requireSize(SheetInput input) {
        entries("stats", input.stats());
        entries("skills", input.skills());
        entries("experience", input.experience());
        entries("held experience", input.heldExperience());
        if (input.hp() != null) {
            entries("hit locations", input.hp().locations());
            entries("armor points by location", input.hp().locationAp());
            name("hit location table", input.hp().table());
        }
        for (List<SheetInput.Gear> list : Arrays.asList(input.gear(), input.weapons())) {
            if (list == null) {
                continue;
            }
            if (list.size() > MAX_SHEET_ENTRIES) {
                throw Errors.badRequest("A sheet has at most %d pieces of gear and weapons".formatted(MAX_SHEET_ENTRIES));
            }
            for (SheetInput.Gear gear : list) {
                if (gear == null) {
                    continue;
                }
                name("gear", gear.name());
                name("damage", gear.damage());
                name("skill", gear.skill());
                entries("gear stats", gear.stats());
                entries("gear skills", gear.skills());
                if (gear.locationAp() != null && gear.locationAp().size() > MAX_SHEET_ENTRIES) {
                    throw Errors.badRequest("A piece of gear has at most %d locations".formatted(MAX_SHEET_ENTRIES));
                }
            }
        }
        entries("attributes", input.fields());
        entries("resources", input.resources());
        entries("resource maximums", input.resourceMax());
        if (input.description() != null && input.description().length() > MAX_SHEET_DESCRIPTION) {
            throw Errors.badRequest("A description has at most %d characters".formatted(MAX_SHEET_DESCRIPTION));
        }
    }
    private static void entries(String what, @Nullable Map<String, ?> values) {
        if (values == null) {
            return;
        }
        if (values.size() > MAX_SHEET_ENTRIES) {
            throw Errors.badRequest("A sheet has at most %d %s".formatted(MAX_SHEET_ENTRIES, what));
        }
        values.keySet().forEach(key -> name(what, key));
    }
    private static void name(String what, @Nullable String name) {
        if (name != null && name.length() > MAX_SHEET_NAME) {
            throw Errors.badRequest("A name in a sheet's %s has at most %d characters".formatted(what, MAX_SHEET_NAME));
        }
    }
    /**
     * Keeps the sheet file on the sheet, to be matched again when the campaign's stats change: without its description,
     * nor the attribute values too long for a sheet to keep (see {@link SheetFields#kept}). A file whose copy would be
     * over {@link #MAX_SOURCE} characters is refused, as each copy is parsed again on every change of the stats.
     */
    static void remember(CharacterSheet sheet, SheetInput input) {
        Map<String, String> fields = null;
        if (input.fields() != null) {
            fields = new LinkedHashMap<>();
            for (var e : input.fields().entrySet()) {
                if (e.getKey() != null && e.getValue() != null
                        && e.getValue().strip().length() <= SheetFields.MAX_VALUE) {
                    fields.put(e.getKey(), e.getValue());
                }
            }
        }
        String source = JSON.writeValueAsString(new SheetInput(input.stats(), input.skills(), input.hp(),
                input.experience(), input.heldExperience(), input.gear(), input.weapons(), null, fields));
        if (source.length() > MAX_SOURCE) {
            throw Errors.badRequest("A sheet file has at most %d KB besides its description"
                    .formatted(MAX_SOURCE / 1024));
        }
        sheet.setSource(source);
    }
    /**
     * The first {@link #MAX_SHEET_ENTRIES} of the values whose keys are at most {@link #MAX_SHEET_NAME} long; null for
     * none.
     */
    private static <V> @Nullable Map<String, V> withinSize(@Nullable Map<String, V> values) {
        if (values == null) {
            return null;
        }
        Map<String, V> within = new LinkedHashMap<>();
        values.forEach((key, value) -> {
            if (within.size() < MAX_SHEET_ENTRIES && key.length() <= MAX_SHEET_NAME) {
                within.put(key, value);
            }
        });
        return within;
    }
    private static Map<String, SheetInput.Gear> byName(List<SheetInput.Gear> list) {
        Map<String, SheetInput.Gear> byName = new HashMap<>();
        ArchiveFile.listOf(list).stream().filter(g -> g != null && g.name() != null)
                .forEach(g -> byName.putIfAbsent(key(g.name()), g));
        return byName;
    }
    /**
     * A sheet's copy of the gear, on unless it says otherwise. A weapon has the durability it gives, else what
     * {@code before} (the weapon it replaces, or null) had left, capped at the max, else all of it.
     */
    static @NonNull SheetGear sheetGear(GearDto g, String name, @Nullable SheetGear before) {
        WeaponStats weapon = g.weaponStats();
        if (weapon != null) {
            Integer max = weapon.durabilityMax();
            Integer left = weapon.durability();
            Integer had = before == null || before.weapon() == null ? null : before.weapon().durability();
            if (left == null && max != null) {
                left = had == null ? max : Math.min(had, max);
            }
            weapon = weapon.withDurability(max == null ? null : left);
        }
        return new SheetGear(UUID.randomUUID(), name, !Boolean.FALSE.equals(g.active()), g.effects(), weapon);
    }
    static int currentHp(int current, int max) {
        if (current < MIN_CURRENT_HP || current > max) {
            throw Errors.badRequest("The current HP must be from " + MIN_CURRENT_HP + " to " + max);
        }
        return current;
    }
    /** A name as names are compared: trimmed and in lower case; empty for none. */
    static @NonNull String key(@Nullable String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
    }

    static boolean valid(@Nullable Integer value) {
        return value != null && value >= 0 && value <= MAX_VALUE;
    }
}
