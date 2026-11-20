package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignGear;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.repository.CampaignGearRepository;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The campaign's library of gear (armor, items, effects) and weapons: what each piece changes while it is on, armor
 * points at some or all hit locations, and stats and skills up or down, and a weapon's damage and durability. Sheets
 * get copies, which they keep when the library changes.
 */
@Service
@Transactional
public class CampaignGears {

    public static final int MAX_GEAR = 100;
    public static final int MAX_NAME = 40;
    /** Gear changes AP, stats and skills by at most this much either way. */
    public static final int MAX_CHANGE = 999;
    public static final int MAX_LOCATION_NUMBER = HitLocations.MAX_NUMBER;
    public static final int MAX_DAMAGE = 40;
    public static final int MAX_DURABILITY = 999;
    public static final int MAX_SKILL = SheetImporter.MAX_SKILL_NAME;

    private final CampaignGearRepository gear;
    private final CampaignStatRepository stats;

    public CampaignGears(CampaignGearRepository gear, CampaignStatRepository stats) {
        this.gear = gear;
        this.stats = stats;
    }

    @Transactional(readOnly = true)
    public List<GearDto> list(UUID sessionId) {
        return gear.findBySessionIdOrderBySortOrder(sessionId).stream().map(GearDto::from).toList();
    }

    /** Adds gear to a new (e.g. imported) campaign, after checking it like an edit. */
    public void addAll(UUID sessionId, List<GearDto> list) {
        validate(list, statIds(sessionId));
        for (int i = 0; i < list.size(); i++) {
            GearDto g = list.get(i);
            CampaignGear entry = new CampaignGear(sessionId, g.name().trim(), g.effects(), i);
            setWeapon(entry, g);
            gear.save(entry);
        }
    }

    private static void setWeapon(CampaignGear entry, GearDto g) {
        WeaponStats weapon = g.weaponStats();
        entry.setWeapon(weapon == null ? null : weapon.withDurability(null));
    }

    /** Replaces the campaign's library (GM); sheets keep their copies of what is left out. */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, UpdateCampaignGearRequest request) {
        Authorization.requireGm(actor, sessionId);
        if (request == null || request.gear() == null) {
            throw Errors.badRequest("The gear is required");
        }
        List<GearDto> list = request.gear();
        validate(list, statIds(sessionId));
        Map<UUID, CampaignGear> existing = gear.findBySessionIdOrderBySortOrder(sessionId).stream()
                .collect(Collectors.toMap(CampaignGear::getId, Function.identity()));
        Set<UUID> kept = new HashSet<>();
        List<CampaignGear> saved = new ArrayList<>();
        for (int i = 0; i < list.size(); i++) {
            GearDto g = list.get(i);
            CampaignGear entry;
            if (g.id() == null) {
                entry = new CampaignGear(sessionId, g.name().trim(), g.effects(), i);
            } else {
                entry = existing.get(g.id());
                if (entry == null || !kept.add(g.id())) {
                    throw Errors.badRequest("Unknown gear");
                }
                entry.setName(g.name().trim());
                entry.setEffects(g.effects());
                entry.setSortOrder(i);
            }
            setWeapon(entry, g);
            saved.add(entry);
        }
        Set<UUID> removed = new HashSet<>(existing.keySet());
        removed.removeAll(kept);
        gear.deleteAllById(removed);
        gear.flush();
        gear.saveAll(saved);
        return BoardEvent.gearChanged(saved.stream().map(GearDto::from).toList());
    }

    /** A copy of a piece of the campaign's gear, to put on a sheet. */
    @Transactional(readOnly = true)
    public CampaignGear get(UUID sessionId, UUID gearId) {
        return gear.findById(gearId).filter(g -> g.getSessionId().equals(sessionId))
                .orElseThrow(() -> Errors.badRequest("Unknown gear"));
    }

    private Set<UUID> statIds(UUID sessionId) {
        return stats.findBySessionIdOrderBySortOrder(sessionId).stream().map(CampaignStat::getId)
                .collect(Collectors.toSet());
    }

    /**
     * Names present, at most {@link #MAX_NAME} characters and unique (ignoring case); changes within
     * {@link #MAX_CHANGE}; hit location numbers from 1 up, each once; stats the campaign has, skills named, each once.
     * Weapons' damage at most {@link #MAX_DAMAGE} characters, their max durability from 0 to {@link #MAX_DURABILITY}
     * and what is left of it from 0 to the max, and their skill names at most {@link #MAX_SKILL} characters.
     */
    public static void validate(List<GearDto> list, Set<UUID> statIds) {
        if (list.size() > MAX_GEAR) {
            throw Errors.badRequest("There can be at most " + MAX_GEAR + " pieces of gear");
        }
        Set<String> names = new HashSet<>();
        for (GearDto g : list) {
            if (g == null || g.name() == null || g.name().isBlank()) {
                throw Errors.badRequest("Every piece of gear needs a name");
            }
            String name = g.name().trim();
            if (name.length() > MAX_NAME) {
                throw Errors.badRequest("Gear names can be at most " + MAX_NAME + " characters");
            }
            if (!names.add(key(name))) {
                throw Errors.badRequest("There are two pieces of gear called " + name);
            }
            Set<Integer> numbers = new HashSet<>();
            for (ArmorChange a : g.armor()) {
                Integer number = a == null ? null : a.location();
                if (a == null || (number != null && (number < 1 || number > MAX_LOCATION_NUMBER))
                        || !numbers.add(number == null ? 0 : number)) {
                    throw Errors.badRequest("The armor of " + name + " must be at every location or at hit locations"
                            + " numbered from 1 to " + MAX_LOCATION_NUMBER + ", each once");
                }
                checkChange(a.ap(), name);
            }
            Set<UUID> seenStats = new HashSet<>();
            for (StatChange s : g.stats()) {
                if (s == null || s.statId() == null || !statIds.contains(s.statId()) || !seenStats.add(s.statId())) {
                    throw Errors.badRequest(name + " changes an unknown stat, or a stat twice");
                }
                checkChange(s.change(), name);
            }
            Set<String> seenSkills = new HashSet<>();
            for (SkillChange s : g.skills()) {
                if (s == null || s.name() == null || s.name().isBlank() || s.name().trim().length() > MAX_NAME
                        || !seenSkills.add(key(s.name()))) {
                    throw Errors.badRequest(name + " changes a skill without a name, or a skill twice");
                }
                checkChange(s.change(), name);
            }
            if (g.damage() != null && g.damage().length() > MAX_DAMAGE) {
                throw Errors.badRequest("The damage of " + name + " can be at most " + MAX_DAMAGE + " characters");
            }
            Integer max = g.durabilityMax();
            if (max != null && (max < 0 || max > MAX_DURABILITY)) {
                throw Errors.badRequest("The durability of " + name + " must be from 0 to " + MAX_DURABILITY);
            }
            if (g.durability() != null && (max == null || g.durability() < 0 || g.durability() > max)) {
                throw Errors.badRequest("The durability left of " + name + " must be from 0 to its max");
            }
            if (g.skill() != null && g.skill().length() > MAX_SKILL) {
                throw Errors.badRequest("The skill of " + name + " can be at most " + MAX_SKILL + " characters");
            }
        }
    }

    private static void checkChange(int change, String name) {
        if (change < -MAX_CHANGE || change > MAX_CHANGE) {
            throw Errors.badRequest("The changes of " + name + " must be from -" + MAX_CHANGE + " to " + MAX_CHANGE);
        }
    }

    private static String key(String name) {
        return name == null ? "" : name.trim().toLowerCase(Locale.ROOT);
    }

    /**
     * Gear as a file gives it, with stats by abbreviation, as gear with stats by id; what cannot be used (a missing
     * or repeated name, unknown stats, changes out of range, bad hit location numbers) is left out.
     */
    public static List<GearDto> fromFile(List<SheetInput.Gear> list, Map<String, UUID> statIdsByAbbreviation,
                                         boolean onSheet) {
        return fromFile(list, statIdsByAbbreviation, onSheet, false);
    }

    /**
     * The same for weapons ({@code weapons}), keeping their damage (at most {@link #MAX_DAMAGE} characters), skill
     * (at most {@link #MAX_SKILL}) and max durability (from 0 to {@link #MAX_DURABILITY}), and on a sheet what is left
     * of it when the file gives that (from 0 to the max).
     */
    public static List<GearDto> fromFile(List<SheetInput.Gear> list, Map<String, UUID> statIdsByAbbreviation,
                                         boolean onSheet, boolean weapons) {
        List<GearDto> result = new ArrayList<>();
        Set<String> names = new HashSet<>();
        for (SheetInput.Gear g : list) {
            String name = g == null || g.name() == null ? "" : g.name().trim();
            if (name.isEmpty() || name.length() > MAX_NAME || result.size() >= MAX_GEAR || !names.add(key(name))) {
                continue;
            }
            List<ArmorChange> armor = new ArrayList<>();
            if (g.ap() != null && g.ap() != 0 && inRange(g.ap())) {
                armor.add(new ArmorChange(null, g.ap()));
            }
            if (g.locationAp() != null) {
                new TreeMap<>(g.locationAp()).forEach((number, ap) -> {
                    if (number != null && number >= 1 && number <= MAX_LOCATION_NUMBER && ap != null && ap != 0
                            && inRange(ap)) {
                        armor.add(new ArmorChange(number, ap));
                    }
                });
            }
            List<StatChange> statChanges = new ArrayList<>();
            Set<UUID> seenStats = new HashSet<>();
            if (g.stats() != null) {
                g.stats().forEach((abbreviation, change) -> {
                    UUID id = statIdsByAbbreviation.get(key(abbreviation));
                    if (id != null && change != null && inRange(change) && seenStats.add(id)) {
                        statChanges.add(new StatChange(id, change));
                    }
                });
            }
            List<SkillChange> skillChanges = new ArrayList<>();
            Set<String> seenSkills = new HashSet<>();
            if (g.skills() != null) {
                g.skills().forEach((skill, change) -> {
                    String skillName = skill == null ? "" : skill.trim();
                    if (!skillName.isEmpty() && skillName.length() <= MAX_NAME && change != null && inRange(change)
                            && seenSkills.add(key(skillName))) {
                        skillChanges.add(new SkillChange(skillName, change));
                    }
                });
            }
            String damage = g.damage() == null || g.damage().trim().length() > MAX_DAMAGE ? null : g.damage().trim();
            Integer max = g.durability() != null && g.durability() >= 0 && g.durability() <= MAX_DURABILITY
                    ? g.durability() : null;
            Integer left = onSheet && max != null && g.durabilityCurrent() != null && g.durabilityCurrent() >= 0
                    && g.durabilityCurrent() <= max ? g.durabilityCurrent() : null;
            String skill = g.skill() == null || g.skill().trim().length() > MAX_SKILL ? null : g.skill().trim();
            result.add(new GearDto(null, name, onSheet ? !Boolean.FALSE.equals(g.on()) : null, armor, statChanges,
                    skillChanges, weapons, damage, left, max, skill));
        }
        return result;
    }

    /** Gear as a file writes it, with stats by abbreviation; changes of stats the campaign no longer has are left out. */
    public static SheetInput.Gear toFile(String name, Boolean active, GearEffects effects,
                                         Map<UUID, String> abbreviationsById) {
        return toFile(name, active, effects, abbreviationsById, null);
    }

    /** The same for a weapon ({@code weapon} not null), with its damage, skill and durability. */
    public static SheetInput.Gear toFile(String name, Boolean active, GearEffects effects,
                                         Map<UUID, String> abbreviationsById, WeaponStats weapon) {
        WeaponStats w = weapon == null ? WeaponStats.NONE : weapon;
        Map<String, Integer> statChanges = new LinkedHashMap<>();
        effects.stats().forEach(s -> {
            String abbreviation = abbreviationsById.get(s.statId());
            if (abbreviation != null) {
                statChanges.put(abbreviation, s.change());
            }
        });
        Map<String, Integer> skillChanges = new LinkedHashMap<>();
        effects.skills().forEach(s -> skillChanges.put(s.name(), s.change()));
        Integer everywhere = null;
        Map<Integer, Integer> locationAp = new LinkedHashMap<>();
        for (ArmorChange a : effects.armor()) {
            if (a.location() == null) {
                everywhere = a.ap();
            } else {
                locationAp.put(a.location(), a.ap());
            }
        }
        return new SheetInput.Gear(name, active, everywhere, locationAp, statChanges, skillChanges, w.damage(),
                w.durabilityMax(), w.durability(), w.skill());
    }

    private static boolean inRange(int change) {
        return change >= -MAX_CHANGE && change <= MAX_CHANGE;
    }
}
