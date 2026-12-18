package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.LocationHp;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.CharacterSheet.StatValue;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.GearEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.LocationHpEntry;
import se.eris.rrpg.remoterpg.dto.CampaignArchive.SheetEntry;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.ArchiveFile.listOf;
import static se.eris.rrpg.remoterpg.service.SheetImporter.*;

/** Character sheets in a campaign archive: written out by name, and read back into an imported campaign. */
@Service
@Transactional
public class SheetArchive {

    private final CharacterSheetRepository sheets;
    private final SheetCampaigns campaigns;

    public SheetArchive(CharacterSheetRepository sheets, SheetCampaigns campaigns) {
        this.sheets = sheets;
        this.campaigns = campaigns;
    }

    /** Every sheet of the campaign as an archive writes it, by character. */
    @Transactional(readOnly = true)
    public @NonNull List<SheetEntry> archived(UUID sessionId) {
        SheetCampaign campaign = campaigns.load(sessionId);
        Map<UUID, String> statNames = campaign.stats().stream()
                .collect(Collectors.toMap(CampaignStat::getId, CampaignStat::getAbbreviation));
        SheetCampaign.Tables campaignTables = campaign.tables();
        Map<UUID, HitLocation> locationsById = campaignTables.locations().values().stream().flatMap(List::stream)
                .collect(Collectors.toMap(HitLocation::getId, Function.identity()));
        Map<UUID, String> tableNames = campaignTables.list().stream()
                .collect(Collectors.toMap(HitLocationTable::getId, HitLocationTable::getName));
        Map<UUID, String> resourceNames = campaign.rules().resources().stream()
                .collect(Collectors.toMap(Resource::id, Resource::name));
        return sheets.findBySessionId(sessionId).stream()
                .sorted(Comparator.comparing(s -> s.getCharacterId().toString()))
                .map(s -> new SheetEntry(s.getCharacterId(),
                        s.getStats().stream().collect(Collectors.toMap(v -> statNames.get(v.getStatId()),
                                StatValue::getValue, (a, _) -> a, LinkedHashMap::new)),
                        s.getSkills().stream().collect(Collectors.toMap(SkillValue::name, SkillValue::value,
                                (a, _) -> a, LinkedHashMap::new)),
                        s.getTotalHpMax(), s.getTotalHpCurrent(),
                        s.getLocations().stream().map(l -> {
                            HitLocation location = locationsById.get(l.getLocationId());
                            HitLocationTable own = campaignTables.of(s);
                            String table = own != null && own.getId().equals(location.getTableId()) ? null
                                    : tableNames.get(location.getTableId());
                            return new LocationHpEntry(location.getName(), l.getMaxHp(), l.getCurrentHp(),
                                    location.getNumber(), l.getAp() == 0 ? null : l.getAp(), table);
                        }).toList(),
                        s.getSkills().stream().filter(v -> v.experience() > 0)
                                .collect(Collectors.toMap(SkillValue::name, SkillValue::experience,
                                        (a, _) -> a, LinkedHashMap::new)),
                        s.getSkills().stream().filter(v -> v.heldExperience() > 0)
                                .collect(Collectors.toMap(SkillValue::name, SkillValue::heldExperience,
                                        (a, _) -> a, LinkedHashMap::new)),
                        s.getStats().stream().filter(v -> v.getModifier() != 0)
                                .collect(Collectors.toMap(v -> statNames.get(v.getStatId()), StatValue::getModifier,
                                        (a, _) -> a, LinkedHashMap::new)),
                        s.getTotalAp() == 0 ? null : s.getTotalAp(),
                        gearEntries(s, false, statNames),
                        s.getHitLocationTableId() == null ? null : tableNames.get(s.getHitLocationTableId()),
                        gearEntries(s, true, statNames),
                        s.getData().fields().isEmpty() ? null : s.getData().fields(),
                        resources(s, resourceNames)))
                .toList();
    }

    /** The sheet's resource values by the resource's name; null when it keeps none of the campaign's resources. */
    private static Map<String, ResourceValue> resources(CharacterSheet sheet, Map<UUID, String> names) {
        Map<String, ResourceValue> values = new TreeMap<>();
        sheet.getResources().forEach((id, value) -> {
            String name = names.get(id);
            if (name != null) {
                values.put(name, value);
            }
        });
        return values.isEmpty() ? null : values;
    }

    /** The sheet's gear ({@code weapons} false) or weapons, as an archive writes them. */
    private static @NonNull List<GearEntry> gearEntries(CharacterSheet sheet, boolean weapons,
                                                        Map<UUID, String> statNames) {
        return sheet.getGear().stream().filter(g -> g.hasWeaponStats() == weapons)
                .map(g -> gearEntry(CampaignGears.toFile(g.name(), g.active(), g.effects(), statNames, g.weapon())))
                .toList();
    }

    public static @NonNull GearEntry gearEntry(SheetInput.Gear g) {
        return new GearEntry(g.name(), g.on(), g.ap(), g.locationAp().isEmpty() ? null : g.locationAp(), null,
                g.stats(), g.skills(), g.damage(), g.durability(), g.durabilityCurrent(), g.skill(), g.type());
    }

    public static SheetInput.@Nullable Gear gearInput(@Nullable GearEntry g) {
        if (g == null) {
            return null;
        }
        if (g.locations() == null || g.locations().isEmpty() || g.ap() == null) {
            return new SheetInput.Gear(g.name(), g.on(), g.ap(), g.locationAp(), g.stats(), g.skills(), g.damage(),
                    g.durability(), g.durabilityCurrent(), g.skill(), g.type());
        }
        Map<Integer, Integer> locationAp = new LinkedHashMap<>();
        g.locations().forEach(n -> locationAp.put(n, g.ap()));
        return new SheetInput.Gear(g.name(), g.on(), null, locationAp, g.stats(), g.skills(), g.damage(),
                g.durability(), g.durabilityCurrent(), g.skill(), g.type());
    }

    /** The archived sheet's resources by name: how much it has ({@code max} false) or its own maximums; null: none. */
    private static @Nullable Map<String, Integer> resourceValues(SheetEntry archived, boolean max) {
        if (archived.resources() == null) {
            return null;
        }
        Map<String, Integer> values = new LinkedHashMap<>();
        archived.resources().forEach((name, value) -> {
            Integer number = value == null ? null : max ? value.max() : value.current();
            if (number != null) {
                values.put(name, number);
            }
        });
        return values;
    }

    /**
     * Restores an archived sheet for an imported character, then its current HP; also at the locations of other tables
     * than its own.
     */
    public void restore(UUID sessionId, UUID characterId, SheetEntry archived) {
        Map<String, Integer> hpLocations = new LinkedHashMap<>();
        Map<String, Integer> apLocations = new LinkedHashMap<>();
        List<LocationHpEntry> others = new ArrayList<>();
        listOf(archived.locations()).forEach(l -> {
            if (l.table() != null && !key(l.table()).equals(key(archived.table()))) {
                others.add(l);
                return;
            }
            hpLocations.put(l.fileKey(), l.max());
            if (l.ap() != null) {
                apLocations.put(l.fileKey(), l.ap());
            }
        });
        SheetCampaign campaign = campaigns.load(sessionId);
        CharacterSheet sheet = new CharacterSheet(characterId, sessionId);
        SheetInput input = new SheetInput(archived.stats(), archived.skills(),
                new SheetInput.Hp(archived.totalMax(), hpLocations, archived.totalAp(), apLocations,
                        archived.table()),
                archived.experience(), archived.heldExperience(),
                listOf(archived.gear()).stream().map(SheetArchive::gearInput).toList(),
                listOf(archived.weapons()).stream().map(SheetArchive::gearInput).toList(), null,
                archived.fields(), resourceValues(archived, false), resourceValues(archived, true));
        apply(campaign, sheet, input, true, archived.statModifiers());
        remember(sheet, input);
        if (sheet.getTotalHpMax() != null && archived.totalCurrent() != null) {
            sheet.setTotalHpCurrent(currentHp(archived.totalCurrent(), sheet.getTotalHpMax()));
        }
        SheetCampaign.Tables campaignTables = campaign.tables();
        SheetCampaign.LocationKeys keys = campaignTables.keys(campaignTables.of(sheet));
        Map<UUID, Integer> currents = new HashMap<>();
        for (LocationHpEntry l : listOf(archived.locations())) {
            HitLocation location = others.contains(l) ? null : keys.find(l.fileKey());
            if (location != null) {
                currents.putIfAbsent(location.getId(), l.current());
            }
        }
        Set<UUID> had = sheet.getLocations().stream().map(LocationHp::getLocationId).collect(Collectors.toSet());
        for (LocationHpEntry l : others) {
            HitLocationTable table = campaignTables.named(l.table());
            HitLocation location = table == null ? null : campaignTables.keys(table).find(l.fileKey());
            if (location != null && valid(l.max()) && had.add(location.getId())) {
                LocationHp hp = new LocationHp(location.getId(), l.max(), currentHp(l.current(), l.max()));
                hp.setAp(valid(l.ap()) ? l.ap() : 0);
                sheet.getLocations().add(hp);
            }
        }
        for (LocationHp hp : sheet.getLocations()) {
            Integer current = currents.get(hp.getLocationId());
            if (current != null) {
                hp.setCurrentHp(currentHp(current, hp.getMaxHp()));
            }
        }
        sheets.save(sheet);
    }
}
