package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.GearEffects.ArmorChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.SkillChange;
import se.eris.rrpg.remoterpg.domain.GearEffects.StatChange;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.WeaponType;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignGearRequest;
import se.eris.rrpg.remoterpg.repository.CampaignGearRepository;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;
import static org.mockito.Mockito.mock;

/**
 * The checks of the campaign's gear library ({@link CampaignGears#validate}), each refusal with its message and each
 * limit accepted at its edge, and what a sheet or archive file's gear keeps ({@link CampaignGears#fromFile}), where
 * what cannot be used is left out rather than refused.
 */
class CampaignGearsValidationTests {

    private static final UUID STR = UUID.randomUUID();
    private static final UUID DEX = UUID.randomUUID();
    private static final Set<UUID> STATS = Set.of(STR, DEX);
    private static final Map<String, UUID> STATS_BY_ABBREVIATION = Map.of("str", STR, "dex", DEX);

    private static GearDto gear(String name) {
        return new GearDto(null, name, null, null, null, null);
    }

    private static GearDto armor(ArmorChange... armor) {
        return new GearDto(null, "Shield", null, Arrays.asList(armor), null, null);
    }

    private static GearDto stats(StatChange... stats) {
        return new GearDto(null, "Ring", null, null, Arrays.asList(stats), null);
    }

    private static GearDto skills(SkillChange... skills) {
        return new GearDto(null, "Boots", null, null, null, Arrays.asList(skills));
    }

    private static GearDto weapon(String damage, Integer durability, Integer durabilityMax, String skill) {
        return new GearDto(null, "Sword", null, null, null, null, true, damage, durability, durabilityMax, skill);
    }

    /** {@code count} pieces of gear named apart. */
    private static List<GearDto> many(int count) {
        return IntStream.range(0, count).mapToObj(i -> gear("Gear " + i)).toList();
    }

    private static Arguments refused(String name, List<GearDto> list, String message) {
        return argumentSet(name, list, message);
    }

    private static Arguments refused(String name, GearDto gear, String message) {
        return argumentSet(name, Arrays.asList(gear), message);
    }

    private static Arguments accepted(String name, List<GearDto> list) {
        return argumentSet(name, list, null);
    }

    private static Arguments accepted(String name, GearDto gear) {
        return argumentSet(name, List.of(gear), null);
    }

    static Stream<Arguments> library() {
        String armorMessage = "The armor of Shield must be at every location or at hit locations numbered from 1 to "
                + CampaignGears.MAX_LOCATION_NUMBER + ", each once";
        String shieldChanges = "The changes of Shield must be from -999 to 999";
        String unknownStat = "Ring changes an unknown stat, or a stat twice";
        String skillMessage = "Boots changes a skill without a name, or a skill twice";
        return Stream.of(
                accepted("no gear", List.of()),
                accepted("100 pieces", many(CampaignGears.MAX_GEAR)),
                refused("101 pieces", many(CampaignGears.MAX_GEAR + 1), "There can be at most 100 pieces of gear"),
                refused("a null piece", (GearDto) null, "Every piece of gear needs a name"),
                refused("no name", gear(null), "Every piece of gear needs a name"),
                refused("a blank name", gear("  "), "Every piece of gear needs a name"),
                accepted("a name of 40 characters", gear("x".repeat(40))),
                refused("a name of 41 characters", gear("x".repeat(41)), "Gear names can be at most 40 characters"),
                refused("two names alike but for case", List.of(gear("Rope"), gear(" rope ")),
                        "There are two pieces of gear called rope"),
                accepted("armor everywhere and at locations 1 and 999",
                        armor(new ArmorChange(null, 2), new ArmorChange(1, 999), new ArmorChange(999, -999))),
                refused("a null armor change", armor((ArmorChange) null), armorMessage),
                refused("armor at location 0", armor(new ArmorChange(0, 1)), armorMessage),
                refused("armor at location 1000", armor(new ArmorChange(1000, 1)), armorMessage),
                refused("armor at a location twice", armor(new ArmorChange(3, 1), new ArmorChange(3, 2)),
                        armorMessage),
                refused("armor everywhere twice", armor(new ArmorChange(null, 1), new ArmorChange(null, 2)),
                        armorMessage),
                refused("1000 armor points", armor(new ArmorChange(1, 1000)), shieldChanges),
                refused("-1000 armor points", armor(new ArmorChange(null, -1000)), shieldChanges),
                accepted("two stats changed by 999 and -999",
                        stats(new StatChange(STR, 999), new StatChange(DEX, -999))),
                refused("a null stat change", stats((StatChange) null), unknownStat),
                refused("a stat change without a stat", stats(new StatChange(null, 1)), unknownStat),
                refused("a stat the campaign does not have", stats(new StatChange(UUID.randomUUID(), 1)),
                        unknownStat),
                refused("a stat changed twice", stats(new StatChange(STR, 1), new StatChange(STR, 2)), unknownStat),
                refused("a stat changed by 1000", stats(new StatChange(STR, 1000)),
                        "The changes of Ring must be from -999 to 999"),
                accepted("a skill named with 40 characters",
                        skills(new SkillChange("s".repeat(40), 999), new SkillChange("Climb", -999))),
                refused("a null skill change", skills((SkillChange) null), skillMessage),
                refused("a skill change without a name", skills(new SkillChange(null, 1)), skillMessage),
                refused("a skill change with a blank name", skills(new SkillChange(" ", 1)), skillMessage),
                refused("a skill named with 41 characters", skills(new SkillChange("s".repeat(41), 1)),
                        skillMessage),
                refused("a skill changed twice, alike but for case",
                        skills(new SkillChange("Climb", 1), new SkillChange(" climb", 2)), skillMessage),
                refused("a skill changed by -1000", skills(new SkillChange("Climb", -1000)),
                        "The changes of Boots must be from -999 to 999"),
                accepted("a weapon at its limits", weapon("d".repeat(40), 999, 999, "k".repeat(40))),
                accepted("a weapon worn out", weapon("1T8", 0, 0, null)),
                accepted("a weapon without durability", weapon(null, null, null, null)),
                refused("damage of 41 characters", weapon("d".repeat(41), null, null, null),
                        "The damage of Sword can be at most 40 characters"),
                refused("a max durability of -1", weapon(null, null, -1, null),
                        "The durability of Sword must be from 0 to 999"),
                refused("a max durability of 1000", weapon(null, null, 1000, null),
                        "The durability of Sword must be from 0 to 999"),
                refused("durability left without a max", weapon(null, 3, null, null),
                        "The durability left of Sword must be from 0 to its max"),
                refused("durability left of -1", weapon(null, -1, 10, null),
                        "The durability left of Sword must be from 0 to its max"),
                refused("more durability left than the max", weapon(null, 11, 10, null),
                        "The durability left of Sword must be from 0 to its max"),
                refused("a skill of 41 characters", weapon(null, null, null, "k".repeat(41)),
                        "The skill of Sword can be at most 40 characters"));
    }

    @ParameterizedTest
    @MethodSource
    void library(List<GearDto> list, String message) {
        if (message == null) {
            assertThatCode(() -> CampaignGears.validate(list, STATS)).doesNotThrowAnyException();
        } else {
            assertThatThrownBy(() -> CampaignGears.validate(list, STATS))
                    .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                        assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                        assertThat(e.getReason()).isEqualTo(message);
                    });
        }
    }

    private static SheetInput.Gear file(String name) {
        return new SheetInput.Gear(name, null, null, null, null, null, null, null, null, null);
    }

    private static SheetInput.Gear fileArmor(Integer ap, Map<Integer, Integer> locationAp) {
        return new SheetInput.Gear("Shield", null, ap, locationAp, null, null, null, null, null, null);
    }

    private static SheetInput.Gear fileStats(Map<String, Integer> stats) {
        return new SheetInput.Gear("Ring", null, null, null, stats, null, null, null, null, null);
    }

    private static SheetInput.Gear fileSkills(Map<String, Integer> skills) {
        return new SheetInput.Gear("Boots", null, null, null, null, skills, null, null, null, null);
    }

    private static SheetInput.Gear fileWeapon(String damage, Integer durability, Integer durabilityCurrent,
                                              String skill) {
        return new SheetInput.Gear("Sword", null, null, null, null, null, damage, durability, durabilityCurrent,
                skill);
    }

    /** A map in the order given, which may have null keys and values. */
    private static <K> Map<K, Integer> map(Object... pairs) {
        Map<K, Integer> map = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            @SuppressWarnings("unchecked")
            K key = (K) pairs[i];
            map.put(key, (Integer) pairs[i + 1]);
        }
        return map;
    }

    private static GearDto kept(String name, List<ArmorChange> armor, List<StatChange> stats,
                                List<SkillChange> skills) {
        return new GearDto(null, name, null, armor, stats, skills);
    }

    private static GearDto keptWeapon(String damage, Integer left, Integer max, String skill) {
        return new GearDto(null, "Sword", null, List.of(), List.of(), List.of(), true, damage, left, max, skill);
    }

    /**
     * What one piece of a file's gear becomes in the library ({@code onSheet} false), as a weapon or not; null when
     * it is left out.
     */
    static Stream<Arguments> fromAFile() {
        List<ArmorChange> none = List.of();
        return Stream.of(
                argumentSet("a null piece is left out", null, false, null),
                argumentSet("a piece without a name is left out", file(null), false, null),
                argumentSet("a blank name is left out", file(" "), false, null),
                argumentSet("a name of 41 characters is left out", file("x".repeat(41)), false, null),
                argumentSet("a name of 40 characters is kept, trimmed", file(" " + "x".repeat(40) + " "), false,
                        kept("x".repeat(40), none, List.of(), List.of())),
                argumentSet("armor points of 0, 1000 or missing are left out",
                        fileArmor(1000, map(1, 0, 2, null, 3, -1000)), false,
                        kept("Shield", none, List.of(), List.of())),
                argumentSet("armor points of 0 everywhere are left out", fileArmor(0, null), false,
                        kept("Shield", none, List.of(), List.of())),
                argumentSet("armor at locations 1 to 999 is kept, in their order",
                        fileArmor(-999, map(999, 5, 0, 1, 1000, 1, 1, 999)), false,
                        kept("Shield", List.of(new ArmorChange(null, -999), new ArmorChange(1, 999),
                                new ArmorChange(999, 5)), List.of(), List.of())),
                argumentSet("unknown, missing or out-of-range stat changes are left out, and a stat's second",
                        fileStats(map("POW", 1, "dex", null, "STR", 1000, "Str", 999, " str ", 2)), false,
                        kept("Ring", none, List.of(new StatChange(STR, 999)), List.of())),
                argumentSet("a skill without a name is left out", fileSkills(map(null, 1)), false,
                        kept("Boots", none, List.of(), List.of())),
                argumentSet("blank, long, missing or out-of-range skill changes are left out, and a skill's second",
                        fileSkills(map(" ", 1, "s".repeat(41), 1, "Hide", null, "Sneak", -1000, " Climb ", -999,
                                "CLIMB", 3)), false,
                        kept("Boots", none, List.of(), List.of(new SkillChange("Climb", -999)))),
                argumentSet("a weapon keeps its damage, skill and durability, trimmed, at their limits",
                        fileWeapon(" " + "d".repeat(40) + " ", 999, 999, "k".repeat(40)), true,
                        keptWeapon("d".repeat(40), null, 999, "k".repeat(40))),
                argumentSet("a weapon's damage and skill of 41 characters are left out",
                        fileWeapon("d".repeat(41), 0, null, "k".repeat(41)), true,
                        keptWeapon(null, null, 0, null)),
                argumentSet("a weapon's durability of -1 is left out, and what is left of it with it",
                        fileWeapon(null, -1, 0, null), true, keptWeapon(null, null, null, null)),
                argumentSet("a weapon's durability of 1000 is left out", fileWeapon(null, 1000, null, null), true,
                        keptWeapon(null, null, null, null)),
                argumentSet("gear that is no weapon keeps none of a weapon's values",
                        fileWeapon("1T8", 10, 5, "Sword"), false, kept("Sword", none, List.of(), List.of())));
    }

    @ParameterizedTest
    @MethodSource
    void fromAFile(SheetInput.Gear gear, boolean weapon, GearDto expected) {
        List<GearDto> result = CampaignGears.fromFile(Arrays.asList(gear), STATS_BY_ABBREVIATION, false, weapon);

        if (expected == null) {
            assertThat(result).isEmpty();
        } else {
            assertThat(result).containsExactly(expected);
        }
    }

    /** What is left of a weapon's durability, and whether a piece is on, on a sheet. */
    static Stream<Arguments> onASheet() {
        return Stream.of(
                argumentSet("on unless it says otherwise", null, null, null, true, null),
                argumentSet("off when it says so", false, null, null, false, null),
                argumentSet("all of it left", true, 10, 10, true, 10),
                argumentSet("none of it left", null, 10, 0, true, 0),
                argumentSet("more left than the max is left out", null, 10, 11, true, null),
                argumentSet("-1 left is left out", null, 10, -1, true, null),
                argumentSet("what is left without a max is left out", null, null, 3, true, null),
                argumentSet("nothing said of what is left", null, 10, null, true, null));
    }

    @ParameterizedTest
    @MethodSource
    void onASheet(Boolean on, Integer durability, Integer durabilityCurrent, boolean active, Integer left) {
        SheetInput.Gear gear = new SheetInput.Gear("Axe", on, null, null, null, null, null, durability,
                durabilityCurrent, null);

        assertThat(CampaignGears.fromFile(List.of(gear), STATS_BY_ABBREVIATION, true, true)).singleElement()
                .satisfies(g -> {
                    assertThat(g.active()).isEqualTo(active);
                    assertThat(g.durabilityMax()).isEqualTo(durability);
                    assertThat(g.durability()).isEqualTo(left);
                });
    }

    /** A file's gear past the library's size, and a name it already has (ignoring case), are left out. */
    static Stream<Arguments> fromAFileOfSeveral() {
        List<SheetInput.Gear> tooMany = new ArrayList<>();
        for (int i = 0; i <= CampaignGears.MAX_GEAR; i++) {
            tooMany.add(file("Gear " + i));
        }
        return Stream.of(
                argumentSet("the 101st piece is left out", tooMany, CampaignGears.MAX_GEAR, "Gear 99"),
                argumentSet("a name alike but for case is left out",
                        List.of(file("Rope"), file(" ROPE"), file("Torch")), 2, "Torch"));
    }

    @ParameterizedTest
    @MethodSource
    void fromAFileOfSeveral(List<SheetInput.Gear> list, int kept, String last) {
        List<GearDto> result = CampaignGears.fromFile(list, STATS_BY_ABBREVIATION, false);

        assertThat(result).hasSize(kept).last().extracting(GearDto::name).isEqualTo(last);
    }

    /** Replacing the library needs the gear: no request, or one without its list, is refused before any is read. */
    static Stream<Arguments> anUpdateWithoutGear() {
        return Stream.of(argumentSet("no request", (Object) null),
                argumentSet("a request without its list", new UpdateCampaignGearRequest(null)));
    }

    @ParameterizedTest
    @MethodSource
    void anUpdateWithoutGear(UpdateCampaignGearRequest request) {
        UUID sessionId = UUID.randomUUID();
        CampaignGears gears = new CampaignGears(mock(CampaignGearRepository.class),
                mock(CampaignStatRepository.class));
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);

        assertThatThrownBy(() -> gears.update(gm, sessionId, request))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getReason()).isEqualTo("The gear is required");
                });
    }

    /** A weapon's type is read ignoring case, one the app does not know is left out, and gear has none. */
    @Test
    void aFileGivesWeaponsTheirType_andWritesItInLowerCase() {
        List<GearDto> weapons = CampaignGears.fromFile(List.of(typed("Spear", "Thrown"), typed("Bow", "ranged"),
                typed("Sword", " melee "), typed("Ballista", "siege"), typed("Club", null)), Map.of(), false, true);
        assertThat(weapons).extracting(GearDto::weaponType).containsExactly(WeaponType.THROWN, WeaponType.RANGED,
                WeaponType.MELEE, null, null);
        assertThat(CampaignGears.fromFile(List.of(typed("Shield", "melee")), Map.of(), false, false))
                .extracting(GearDto::weaponType).containsOnlyNulls();

        SheetInput.Gear file = CampaignGears.toFile("Bow", null, GearEffects.NONE, Map.of(),
                weapons.get(1).weaponStats());
        assertThat(file.type()).isEqualTo("ranged");
        assertThat(CampaignGears.toFile("Club", null, GearEffects.NONE, Map.of(), weapons.get(4).weaponStats())
                .type()).isNull();
    }

    private static SheetInput.Gear typed(String name, String type) {
        return new SheetInput.Gear(name, null, null, null, null, null, "1T6", null, null, null, type);
    }

    /** A file names stats by abbreviation; a change of a stat the campaign no longer has is left out. */
    @Test
    void toAFileLeavesOutStatsTheCampaignNoLongerHas() {
        GearEffects effects = new GearEffects(List.of(new ArmorChange(null, 1), new ArmorChange(2, 3)),
                List.of(new StatChange(STR, 1), new StatChange(UUID.randomUUID(), 2)),
                List.of(new SkillChange("Climb", -1)));

        SheetInput.Gear file = CampaignGears.toFile("Cloak", true, effects, Map.of(STR, "STR"), null);

        assertThat(file).isEqualTo(new SheetInput.Gear("Cloak", true, 1, Map.of(2, 3), Map.of("STR", 1),
                Map.of("Climb", -1), null, null, null, null));
    }
}
