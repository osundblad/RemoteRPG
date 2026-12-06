package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.HitLocation;
import se.eris.rrpg.remoterpg.domain.HitLocationTable;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import tools.jackson.databind.json.JsonMapper;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;

/**
 * A sheet file is put on a sheet against the campaign given, with nothing read or saved: the stats and hit locations
 * it names are matched, what the campaign does not have is left out, and current HP is kept within the new max.
 */
class SheetImporterTests {

    private final GameSession session = new GameSession("Campaign", "CODE1234");
    private final UUID sessionId = session.getId();
    private final CampaignStat str = new CampaignStat(sessionId, "Strength", "STR", 0);
    private final CampaignStat dex = new CampaignStat(sessionId, "Dexterity", "DEX", 1);
    private final HitLocationTable humanoid = new HitLocationTable(sessionId, "Humanoid", HitRoll.only(20), 0);
    private final HitLocation head = new HitLocation(sessionId, humanoid.getId(), 1, "Head", RollRange.only(19, 20), 0);
    private final HitLocation chest = new HitLocation(sessionId, humanoid.getId(), 2, "Chest", RollRange.only(12, 18),
            1);
    private final SheetCampaign campaign = new SheetCampaign(session, List.of(str, dex),
            new SheetCampaign.Tables(List.of(humanoid), Map.of(humanoid.getId(), List.of(head, chest))));

    private static Map<String, Integer> map(Object... pairs) {
        Map<String, Integer> map = new LinkedHashMap<>();
        for (int i = 0; i < pairs.length; i += 2) {
            map.put((String) pairs[i], (Integer) pairs[i + 1]);
        }
        return map;
    }

    @Test
    void matchesTheCampaignsStatsAndHitLocations_andLeavesOutTheRest() {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        SheetInput input = Dtos.sheetInput(map("str", 14, "DEX", 1000, "POW", 9), map("Swords", 55),
                Dtos.sheetInputHp(12, map("1", 4, "2", 6, "9", 3), 2, null), null, null, null, null, null);

        SheetImporter.apply(campaign, sheet, input, true);

        assertThat(sheet.getStats()).singleElement().satisfies(s -> {
            assertThat(s.getStatId()).isEqualTo(str.getId());
            assertThat(s.getValue()).isEqualTo(14);
        }); // DEX is out of range, POW is no stat of the campaign
        assertThat(sheet.getSkills()).singleElement().satisfies(s -> assertThat(s.value()).isEqualTo(55));
        assertThat(sheet.getLocations()).extracting(CharacterSheet.LocationHp::getLocationId)
                .containsExactly(head.getId(), chest.getId());
        assertThat(sheet.getTotalHpMax()).isEqualTo(12);
        assertThat(sheet.getTotalAp()).isEqualTo(2);
    }

    @Test
    void keepsCurrentHpWithinTheNewMax() {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        SheetImporter.apply(campaign, sheet, Dtos.sheetInput(null, null, Dtos.sheetInputHp(12, map("1", 5), null, null),
                null, null, null, null, null), true);
        sheet.setTotalHpCurrent(3);

        SheetImporter.apply(campaign, sheet, Dtos.sheetInput(null, null, Dtos.sheetInputHp(2, map("1", 5), null, null),
                null, null, null, null, null), true);

        assertThat(sheet.getTotalHpCurrent()).isEqualTo(2);
    }

    @Test
    void refusesASheetFileOfAnySize() {
        Map<String, Integer> stats = new LinkedHashMap<>();
        for (int i = 0; i <= SheetImporter.MAX_SHEET_ENTRIES; i++) {
            stats.put("S" + i, 1);
        }
        assertThatThrownBy(() -> SheetImporter.apply(campaign, new CharacterSheet(UUID.randomUUID(), sessionId),
                Dtos.sheetInput(stats, null, null, null, null, null, null, null), true))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("at most");
    }

    /** {@code count} entries named apart, each 1. */
    private static Map<String, Integer> entries(int count) {
        Map<String, Integer> map = new LinkedHashMap<>();
        for (int i = 0; i < count; i++) {
            map.put("E" + i, 1);
        }
        return map;
    }

    /** {@code count} locations numbered from 1, each 1. */
    private static Map<Integer, Integer> locations(int count) {
        Map<Integer, Integer> map = new LinkedHashMap<>();
        for (int i = 1; i <= count; i++) {
            map.put(i, 1);
        }
        return map;
    }

    private static List<SheetInput.Gear> gearList(int count) {
        List<SheetInput.Gear> list = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            list.add(gear("G" + i));
        }
        return list;
    }

    private static SheetInput.Gear gear(String name) {
        return new SheetInput.Gear(name, null, null, null, null, null, null, null, null, null);
    }

    private static SheetInput input(Map<String, Integer> stats, Map<String, Integer> skills,
                                    Map<String, Integer> experience, Map<String, Integer> heldExperience) {
        return new SheetInput(stats, skills, null, experience, heldExperience, null, null, null, null);
    }

    private static SheetInput hp(SheetInput.Hp hp) {
        return new SheetInput(null, null, hp, null, null, null, null, null, null);
    }

    private static SheetInput gear(List<SheetInput.Gear> gear, List<SheetInput.Gear> weapons) {
        return new SheetInput(null, null, null, null, null, gear, weapons, null, null);
    }

    private static Arguments refused(String name, SheetInput input, String message) {
        return argumentSet(name, input, message);
    }

    /** The size of a sheet file: each kind of entry, name and the description at and past its limit. */
    static Stream<Arguments> sizes() {
        String longName = "n".repeat(SheetImporter.MAX_SHEET_NAME + 1);
        int most = SheetImporter.MAX_SHEET_ENTRIES;
        SheetInput.Gear weapon = new SheetInput.Gear("Axe", null, null, null, null, null, "d".repeat(100), 9, 9,
                "k".repeat(100));
        return Stream.of(
                refused("no sheet", null, "The sheet is required"),
                refused("301 stats", input(entries(most + 1), null, null, null), "A sheet has at most 300 stats"),
                refused("a stat named with 101 characters", input(map(longName, 1), null, null, null),
                        "A name in a sheet's stats has at most 100 characters"),
                refused("301 skills", input(null, entries(most + 1), null, null), "A sheet has at most 300 skills"),
                refused("experience of a skill named with 101 characters", input(null, null, map(longName, 1), null),
                        "A name in a sheet's experience has at most 100 characters"),
                refused("held experience of 301 skills", input(null, null, null, entries(most + 1)),
                        "A sheet has at most 300 held experience"),
                refused("301 hit locations", hp(new SheetInput.Hp(1, entries(most + 1))),
                        "A sheet has at most 300 hit locations"),
                refused("armor at a hit location named with 101 characters",
                        hp(new SheetInput.Hp(1, null, null, map(longName, 1), null)),
                        "A name in a sheet's armor points by location has at most 100 characters"),
                refused("a hit location table named with 101 characters",
                        hp(new SheetInput.Hp(1, null, null, null, longName)),
                        "A name in a sheet's hit location table has at most 100 characters"),
                refused("301 pieces of gear", gear(gearList(most + 1), null),
                        "A sheet has at most 300 pieces of gear and weapons"),
                refused("301 weapons", gear(null, gearList(most + 1)),
                        "A sheet has at most 300 pieces of gear and weapons"),
                refused("gear named with 101 characters", gear(List.of(gear(longName)), null),
                        "A name in a sheet's gear has at most 100 characters"),
                refused("damage of 101 characters",
                        gear(null, List.of(new SheetInput.Gear("Axe", null, null, null, null, null, longName, null,
                                null, null))),
                        "A name in a sheet's damage has at most 100 characters"),
                refused("a weapon's skill of 101 characters",
                        gear(null, List.of(new SheetInput.Gear("Axe", null, null, null, null, null, null, null, null,
                                longName))),
                        "A name in a sheet's skill has at most 100 characters"),
                refused("gear changing 301 stats",
                        gear(List.of(new SheetInput.Gear("Ring", null, null, null, entries(most + 1), null, null,
                                null, null, null)), null),
                        "A sheet has at most 300 gear stats"),
                refused("gear changing a skill named with 101 characters",
                        gear(List.of(new SheetInput.Gear("Ring", null, null, null, null, map(longName, 1), null,
                                null, null, null)), null),
                        "A name in a sheet's gear skills has at most 100 characters"),
                refused("gear at 301 locations",
                        gear(List.of(new SheetInput.Gear("Mail", null, null, locations(most + 1), null, null, null,
                                null, null, null)), null),
                        "A piece of gear has at most 300 locations"),
                refused("301 attributes", new SheetInput(null, null, null, null, null, null, null, null,
                                texts(most + 1, "x")),
                        "A sheet has at most 300 attributes"),
                refused("an attribute keyed with 101 characters", new SheetInput(null, null, null, null, null, null,
                                null, null, Map.of(longName, "x")),
                        "A name in a sheet's attributes has at most 100 characters"),
                refused("a description of 4001 characters",
                        new SheetInput(null, null, null, null, null, null, null, "d".repeat(4001), null),
                        "A description has at most 4000 characters"),
                argumentSet("every kind at its most", new SheetInput(entries(most), entries(most),
                        new SheetInput.Hp(1, entries(most), 1, entries(most), "t".repeat(100)), entries(most),
                        entries(most), Arrays.asList(null, new SheetInput.Gear("n".repeat(100), null, null,
                                locations(most), entries(most), entries(most), null, null, null, null)),
                        List.of(weapon), "d".repeat(4000), texts(most, "x")), null));
    }

    /** {@code count} texts keyed apart, each {@code value}. */
    private static Map<String, String> texts(int count, String value) {
        Map<String, String> map = new LinkedHashMap<>();
        for (int i = 0; i < count; i++) {
            map.put("A" + i, value);
        }
        return map;
    }

    /** The kept copy leaves out the description and the attribute values too long for a sheet to keep. */
    @Test
    void theKeptCopyLeavesOutWhatNoSheetKeeps() {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("ras", "Alv");
        fields.put("hand", " " + "v".repeat(SheetFields.MAX_VALUE) + " ");
        fields.put("long", "v".repeat(SheetFields.MAX_VALUE + 1));
        fields.put("none", null);
        fields.put(null, "x");

        SheetImporter.remember(sheet, new SheetInput(map("STR", 9), null, null, null, null, null, null, "Tall",
                fields));

        assertThat(sheet.getSource()).contains("\"STR\":9", "\"ras\":\"Alv\"", "\"hand\"")
                .doesNotContain("Tall", "\"long\"", "\"none\"", "\"x\"");
    }

    /**
     * A file within every count and name limit can still be large (gear changing hundreds of stats with long names);
     * its kept copy, parsed again for every sheet when the campaign's stats change, is refused over 256 KB.
     */
    @Test
    void aSheetFileWhoseKeptCopyIsTooLargeIsRefused() {
        Map<String, Integer> stats = new LinkedHashMap<>();
        for (int i = 0; i < SheetImporter.MAX_SHEET_ENTRIES; i++) {
            stats.put("%03d".formatted(i) + "s".repeat(SheetImporter.MAX_SHEET_NAME - 3), 1);
        }
        List<SheetInput.Gear> gear = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            gear.add(new SheetInput.Gear("G" + i, null, null, null, stats, null, null, null, null, null));
        }
        SheetInput input = new SheetInput(null, null, null, null, null, gear, null, null, null);
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        SheetImporter.requireSize(input);

        assertThatThrownBy(() -> SheetImporter.remember(sheet, input))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getReason()).isEqualTo("A sheet file has at most 256 KB besides its description");
                });
        assertThat(sheet.getSource()).isNull();

        SheetImporter.remember(sheet, new SheetInput(null, null, null, null, null, gear.subList(0, 7), null,
                null, null));
        assertThat(sheet.getSource().length()).isLessThanOrEqualTo(SheetImporter.MAX_SOURCE);
    }

    /**
     * A copy kept before the attributes were checked may hold more of them, or longer keys, than a file may give now;
     * rematching leaves those out (none could be kept) rather than refusing, and keeps the ones it can.
     */
    @Test
    void rematchingACopyKeptBeforeTheAttributesWereCheckedKeepsWhatItCan() {
        session.setRules(session.getRules().withFields(List.of(new SheetField("ras", null, List.of()))));
        Map<String, String> fields = new LinkedHashMap<>();
        fields.put("r".repeat(SheetImporter.MAX_SHEET_NAME + 1), "x");
        fields.put("ras", "Alv");
        fields.putAll(texts(SheetImporter.MAX_SHEET_ENTRIES + 1, "x"));
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        sheet.setSource(JsonMapper.builder().build().writeValueAsString(new SheetInput(null, null, null, null, null,
                null, null, null, fields)));

        SheetImporter.rematch(campaign, sheet);

        assertThat(sheet.getData().fields()).containsExactly(Map.entry("ras", "Alv"));
    }

    /**
     * A copy kept before the sizes were checked may also hold more stats or hit locations, or longer names, than a
     * file may give now; rematching leaves those out rather than refusing (which would refuse the change of the
     * campaign's stats or hit points for every sheet), and keeps the ones it can.
     */
    @Test
    void rematchingACopyKeptBeforeTheSizesWereCheckedKeepsWhatItCan() {
        String tooLong = "x".repeat(SheetImporter.MAX_SHEET_NAME + 1);
        Map<String, Integer> stats = map(tooLong, 1, "STR", 14);
        stats.putAll(entries(SheetImporter.MAX_SHEET_ENTRIES));
        stats.put("DEX", 12); // past the most a file may give
        Map<String, Integer> locations = map(tooLong, 3, "1", 6);
        locations.putAll(entries(SheetImporter.MAX_SHEET_ENTRIES));
        Map<String, Integer> locationAp = map(tooLong, 1, "1", 2);
        locationAp.putAll(entries(SheetImporter.MAX_SHEET_ENTRIES));
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        sheet.setSource(JsonMapper.builder().build().writeValueAsString(new SheetInput(stats, null,
                new SheetInput.Hp(10, locations, 1, locationAp, "t".repeat(SheetImporter.MAX_SHEET_NAME + 1)), null,
                null, null, null, null, null)));

        SheetImporter.rematch(campaign, sheet);

        assertThat(sheet.getStats()).extracting(CharacterSheet.StatValue::getStatId).containsExactly(str.getId());
        assertThat(sheet.getLocations()).singleElement().satisfies(l -> {
            assertThat(l.getLocationId()).isEqualTo(head.getId());
            assertThat(l.getMaxHp()).isEqualTo(6);
            assertThat(l.getAp()).isEqualTo(2);
        });
        assertThat(sheet.getTotalHpMax()).isEqualTo(10);
        assertThat(sheet.getTotalAp()).isEqualTo(1);
        assertThat(sheet.getHitLocationTableId()).isNull();
    }

    @ParameterizedTest
    @MethodSource
    void sizes(SheetInput input, String message) {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        if (message == null) {
            assertThatCode(() -> SheetImporter.apply(campaign, sheet, input, true)).doesNotThrowAnyException();
        } else {
            assertThatThrownBy(() -> SheetImporter.apply(campaign, sheet, input, true))
                    .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                        assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                        assertThat(e.getReason()).isEqualTo(message);
                    });
        }
    }

    /** What of a file's stats, skills, experience and hit locations is used, and what is left out. */
    static Stream<Arguments> leftOut() {
        Map<String, Integer> stats = map(null, 5, "POW", 5, "STR", null, "Str", -1, "str", 1000, " str ", 7,
                "STR ", 8);
        Map<String, Integer> skills = map(null, 1, "s".repeat(41), 1, "Swords", 1000, "Bows", null, " Swords ", 50,
                "swords", 60);
        Map<String, Integer> experience = map("swords", -1, "Swords", null, " SWORDS ", 5, "Swords ", 9);
        Map<String, Integer> held = map("swords", -1, "Swords", null, "swords ", 3, "SWORDS", 4);
        Function<CharacterSheet, Object> statValues = s -> s.getStats().stream()
                .map(v -> v.getValue() + "/" + v.getModifier()).toList();
        Function<CharacterSheet, Object> skillsOf = CharacterSheet::getSkills;
        Function<CharacterSheet, Object> locationValues = s -> s.getLocations().stream()
                .map(l -> l.getMaxHp() + "/" + l.getAp()).toList();
        return Stream.of(
                argumentSet("unknown, missing and out-of-range stat values, and a stat's second",
                        input(stats, null, null, null), true, statValues, List.of("7/0")),
                argumentSet("skills without a name, with a long one, with a missing or out-of-range value, and a"
                                + " skill's second",
                        input(null, skills, null, null), true, skillsOf,
                        List.of(new SkillValue("Swords", 50, 0, 0))),
                argumentSet("experience and held experience below 0 or missing, and a skill's second",
                        input(null, map("Swords", 50), experience, held), true,
                        skillsOf,
                        List.of(new SkillValue("Swords", 50, 5, 3))),
                argumentSet("held experience from a player is left out",
                        input(null, map("Swords", 50), null, held), false,
                        skillsOf,
                        List.of(new SkillValue("Swords", 50, 0, 0))),
                argumentSet("the 101st skill is left out", input(null, entries(SheetImporter.MAX_SKILLS + 1), null,
                                null), true, (Function<CharacterSheet, Object>) s -> s.getSkills().size(),
                        SheetImporter.MAX_SKILLS),
                argumentSet("unknown hit locations, HP out of range and a location's second",
                        hp(new SheetInput.Hp(10, map("9", 5, "1", 1000, " 1 ", 4, "Head", 6), null,
                                map("9", 1, "1", -1, "Head", 3, "head", 2), null)), true, locationValues,
                        List.of("4/3")),
                argumentSet("no hit locations", hp(new SheetInput.Hp(12, null)), true, locationValues, List.of()));
    }

    @ParameterizedTest
    @MethodSource
    void leftOut(SheetInput input, boolean gm, Function<CharacterSheet, Object> read, Object expected) {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);

        SheetImporter.apply(campaign, sheet, input, gm);

        assertThat(read.apply(sheet)).isEqualTo(expected);
    }

    /** A modifier given for a stat replaces the one it had, limited so the stat stays from 0 to 999. */
    static Stream<Arguments> modifiers() {
        return Stream.of(
                argumentSet("a modifier is kept", map("str", 5), 5),
                argumentSet("one for a stat the campaign does not have is left out", map("POW", 5), 2),
                argumentSet("a missing one is left out", map("STR", null), 2),
                argumentSet("one above the most is limited", map("STR", 2000), 989),
                argumentSet("one below the least is limited", map("STR", -50), -10));
    }

    @ParameterizedTest
    @MethodSource
    void modifiers(Map<String, Integer> modifiers, int modifier) {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        sheet.getStats().add(new CharacterSheet.StatValue(str.getId(), 10, 2));

        SheetImporter.apply(campaign, sheet, input(map("STR", 10), null, null, null), true, modifiers);

        assertThat(sheet.getStats()).singleElement().extracting(CharacterSheet.StatValue::getModifier)
                .isEqualTo(modifier);
    }

    /** What is left of a weapon put on a sheet, given the one of its name it replaces. */
    static Stream<Arguments> durabilityLeft() {
        GearEffects none = GearEffects.NONE;
        return Stream.of(
                argumentSet("all of it, replacing nothing", 10, null, null, 10),
                argumentSet("all of it, replacing gear that is no weapon", 10, null,
                        new SheetGear(UUID.randomUUID(), "Axe", true, none), 10),
                argumentSet("what the weapon it replaces had", 10, null,
                        new SheetGear(UUID.randomUUID(), "Axe", true, none, new WeaponStats(null, null, 20, 4)), 4),
                argumentSet("what the weapon it replaces had, at most the max", 10, null,
                        new SheetGear(UUID.randomUUID(), "Axe", true, none, new WeaponStats(null, null, 20, 15)), 10),
                argumentSet("what the file gives", 10, 7,
                        new SheetGear(UUID.randomUUID(), "Axe", true, none, new WeaponStats(null, null, 20, 4)), 7),
                argumentSet("none without a max", null, null,
                        new SheetGear(UUID.randomUUID(), "Axe", true, none, new WeaponStats(null, null, 20, 4)),
                        null));
    }

    @ParameterizedTest
    @MethodSource
    void durabilityLeft(Integer max, Integer left, SheetGear before, Integer expected) {
        GearDto axe = new GearDto(null, "Axe", null, null, null, null, true, "1T8", left, max, null);

        assertThat(SheetImporter.sheetGear(axe, "Axe", before).weapon().durability()).isEqualTo(expected);
    }

    @ParameterizedTest
    @CsvSource({"-1000, 10, The current HP must be from -999 to 10", "11, 10, The current HP must be from -999 to 10",
            "-999, 10,", "10, 10,"})
    void currentHpIsFromMinus999ToTheMax(int current, int max, String message) {
        if (message == null) {
            assertThat(SheetImporter.currentHp(current, max)).isEqualTo(current);
        } else {
            assertThatThrownBy(() -> SheetImporter.currentHp(current, max))
                    .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                        assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
                        assertThat(e.getReason()).isEqualTo(message);
                    });
        }
    }

    @Test
    void rematchingASheetWithoutAFileLeavesItAsItIs() {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        sheet.setTotalHpMax(7);

        SheetImporter.rematch(campaign, sheet);

        assertThat(sheet.getTotalHpMax()).isEqualTo(7);
        assertThat(sheet.getStats()).isEmpty();
    }

    /**
     * Rematching gives the sheet's gear and weapons the stat changes of the file's piece of their name; a piece the
     * file has not, and the file's pieces without a name, change nothing.
     */
    @Test
    void rematchingGivesGearTheFilesStatChanges_byNameAndKind() {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), sessionId);
        SheetInput.Gear ring = new SheetInput.Gear("Ring", null, null, null, map("str", 2), null, null, null, null,
                null);
        SheetInput.Gear axe = new SheetInput.Gear("Axe", null, null, null, map("DEX", 1), null, null, null, null,
                null);
        SheetImporter.remember(sheet, new SheetInput(null, null, null, null, null,
                Arrays.asList(null, gear(null), ring), List.of(axe), null, null));
        SheetGear cloak = new SheetGear(UUID.randomUUID(), "Cloak", true, GearEffects.NONE);
        sheet.setGear(List.of(new SheetGear(UUID.randomUUID(), "ring", true, GearEffects.NONE),
                new SheetGear(UUID.randomUUID(), "Axe", true, GearEffects.NONE, new WeaponStats("1T8", null, 9, 9)),
                new SheetGear(UUID.randomUUID(), "Ring", true, GearEffects.NONE, new WeaponStats("1T4", null, 9, 9)),
                cloak));

        SheetImporter.rematch(campaign, sheet);

        assertThat(sheet.getGear()).extracting(g -> g.effects().stats()).containsExactly(
                List.of(new GearEffects.StatChange(str.getId(), 2)),
                List.of(new GearEffects.StatChange(dex.getId(), 1)),
                List.of(), List.of());
        assertThat(sheet.getGear().getLast()).isEqualTo(cloak);
    }
}
