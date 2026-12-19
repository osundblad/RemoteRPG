package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.HitRoll;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.RollRange;
import se.eris.rrpg.remoterpg.domain.SheetData;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.domain.SkillValue;
import se.eris.rrpg.remoterpg.domain.StatModifierStyle;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.WeaponStats;
import se.eris.rrpg.remoterpg.domain.WeaponType;
import se.eris.rrpg.remoterpg.dto.GearDto;
import tools.jackson.databind.json.JsonMapper;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class JsonColumnTests {

    /** A value of its own, to see the column's rules apart from those of the play state's values. */
    record Size(int width, int height) {
        static final Size NONE = new Size(0, 0);
    }

    /**
     * Text stored before JSON coming in was refused NUL may hold its escape: it is read without NUL, in texts and in
     * names, so that it can be copied into a plain column, exported and imported again.
     */
    @Nested
    class StoredNul {

        @Test
        void aStoredNulIsLeftOutOfTextsAndNames() {
            SheetData read = JsonColumn.SHEET_DATA.read(
                    "{\"fields\":{\"na\\u0000me\":\"Gro\\u0000k\"},\"description\":\"Big\\u0000\"}");

            assertThat(read.fields()).containsExactly(Map.entry("name", "Grok"));
            assertThat(read.description()).isEqualTo("Big");
        }

        /** An escaped backslash before "u0000" is no NUL: the text keeps it. */
        @Test
        void anEscapedBackslashBeforeU0000IsKept() {
            SheetData read = JsonColumn.SHEET_DATA.read("{\"description\":\"a\\\\u0000b\"}");

            assertThat(read.description()).isEqualTo("a\\u0000b");
        }
    }

    @Nested
    class Rules {

        @Test
        void aNullableColumnKeepsNullAsNull_bothWays() {
            JsonColumn<Size> column = JsonColumn.nullable(Size.class);

            assertThat(column.write(null)).isNull();
            assertThat(column.read(null)).isNull();
            assertThat(column.read("  ")).isNull();
            assertThat(column.read(column.write(new Size(3, 4)))).isEqualTo(new Size(3, 4));
        }

        @Test
        void aColumnWithADefaultWritesNullAsTheDefault_andReadsNothingAsIt() {
            JsonColumn<Size> column = JsonColumn.withDefault(Size.class, Size.NONE);

            assertThat(column.write(null)).isEqualTo("{\"width\":0,\"height\":0}");
            assertThat(column.write(Size.NONE)).isEqualTo("{\"width\":0,\"height\":0}");
            assertThat(column.read(null)).isEqualTo(Size.NONE);
            assertThat(column.read("")).isEqualTo(Size.NONE);
        }

        @Test
        void valuesThatWriteNullAreWrittenSo_andTheOthersAsJson() {
            JsonColumn<Size> column = new JsonColumn<>(Size.class, Size.NONE,
                    size -> size == null || size.width() == 0);

            assertThat(column.write(new Size(0, 5))).isNull();
            assertThat(column.write(null)).isNull();
            assertThat(column.write(new Size(2, 5))).isEqualTo("{\"width\":2,\"height\":5}");
            assertThat(column.read(null)).isEqualTo(Size.NONE);
        }

        @Test
        void aListColumnReadsNothingAsAnEmptyList_andKeepsItsNullsInPlace() {
            JsonColumn<List<Size>> column = JsonColumn.listOf(Size.class);

            assertThat(column.read(null)).isEmpty();
            assertThat(column.read(" ")).isEmpty();
            assertThat(column.write(null)).isEqualTo("[]");
            List<Size> sizes = Arrays.asList(new Size(1, 2), null);
            assertThat(column.write(sizes)).isEqualTo("[{\"width\":1,\"height\":2},null]");
            assertThat(column.read(column.write(sizes))).isEqualTo(sizes);
        }
    }

    @Nested
    class HitRollColumns {

        @Test
        void aTablesRollsAndALocationsRangesAreTheirJson() {
            List<HitRoll> rolls = List.of(new HitRoll("Melee", 20), new HitRoll("Ranged", 6));
            List<RollRange> ranges = Arrays.asList(new RollRange(1, 3), null);

            assertThat(JsonColumn.HIT_ROLLS.write(rolls))
                    .isEqualTo("[{\"name\":\"Melee\",\"die\":20},{\"name\":\"Ranged\",\"die\":6}]");
            assertThat(JsonColumn.HIT_ROLLS.read(JsonColumn.HIT_ROLLS.write(rolls))).isEqualTo(rolls);
            assertThat(JsonColumn.ROLL_RANGES.write(ranges)).isEqualTo("[{\"from\":1,\"to\":3},null]");
            assertThat(JsonColumn.ROLL_RANGES.read(JsonColumn.ROLL_RANGES.write(ranges))).isEqualTo(ranges);
        }
    }

    @Nested
    class CampaignRulesColumn {

        private final JsonColumn<CampaignRules> column = JsonColumn.RULES;

        @Test
        void optionsMissingFromTheStoredRulesGetTheirDefaults() {
            CampaignRules rules = column.read("{\"playersDraw\": false, \"futureOption\": 3}");
            assertThat(rules.playersDraw()).isFalse();
            assertThat(rules.playersMoveAnyPc()).isTrue();
            assertThat(rules.playersAddTokens()).isTrue();
            assertThat(rules.doorThickness()).isEqualTo(CampaignRules.DEFAULT_DOOR_THICKNESS);
            assertThat(rules.hitPointsEnabled()).isFalse();
            assertThat(rules.totalHpUsed()).isTrue();
            assertThat(rules.hitLocationsUsed()).isTrue();
            assertThat(rules.locationsReduceTotal()).isFalse();
            assertThat(rules.armorEnabled()).isFalse();
            assertThat(rules.trackExperience()).isFalse();
            assertThat(rules.statModifierStyle()).isEqualTo(StatModifierStyle.CHEVRON);
            assertThat(rules.derivedValues()).isEmpty();
            assertThat(rules.tokenSnap()).isEqualTo(TokenSnap.FREE);
            assertThat(rules.campaignImageId()).as("no picture").isNull();
            assertThat(column.read(null)).isEqualTo(CampaignRules.DEFAULT);
        }

        @Test
        void anAttributeSavedBeforeTheyHadATypeIsText() {
            CampaignRules rules = column.read(
                    "{\"fields\":[{\"key\":\"ras\",\"label\":\"Ras\",\"choices\":[\"Alv\"]}]}");
            assertThat(rules.fields()).containsExactly(
                    new SheetField("ras", "Ras", List.of("Alv"), SheetField.Type.TEXT));
            CampaignRules numbers = CampaignRules.DEFAULT.withFields(List.of(
                    new SheetField("syn", null, null, SheetField.Type.NUMBER)));
            assertThat(column.read(column.write(numbers))).isEqualTo(numbers);
        }

        @Test
        void rulesAreKeptWithEveryOption_andNoRulesAreTheDefaults() {
            CampaignRules rules = CampaignRules.DEFAULT.withTrackExperience(true).withDoorThickness(24)
                    .withStatModifierStyle(StatModifierStyle.DELTA).withTokenSnap(TokenSnap.HALF)
                    .withDerivedValues(List.of(new DerivedValue("Skadebonus", "weapons",
                            "$STY + $STO > 25 ? '+T6' : ''")));
            assertThat(column.read(column.write(rules))).isEqualTo(rules);
            assertThat(column.write(CampaignRules.DEFAULT)).contains("\"hitLocationsUsed\":true");
            assertThat(column.write(null)).isEqualTo(column.write(CampaignRules.DEFAULT));
        }
    }

    @Nested
    class SheetDataColumn {

        private final JsonColumn<SheetData> column = JsonColumn.SHEET_DATA;

        @Test
        void theSkillsAreKeptInTheirOrder_besideTheFieldValues() {
            SheetData data = new SheetData(Map.of("ras", "Alv"),
                    List.of(new SkillValue("Smyga", 14, 2, 1), new SkillValue("Lyssna", 13, 0, 0)), null);
            String json = column.write(data);

            assertThat(json).contains(
                    "\"skills\":[{\"name\":\"Smyga\",\"value\":14,\"experience\":2,\"heldExperience\":1}");
            assertThat(column.read(json)).isEqualTo(data);
        }

        @Test
        void theGearIsKeptInItsOrder_beside_theSkillsAndFields() {
            UUID id = UUID.randomUUID();
            SheetData data = new SheetData(Map.of("ras", "Alv"), List.of(new SkillValue("Smyga", 14, 0, 0)),
                    List.of(new SheetGear(id, "Ringbrynja", true, new GearEffects(
                                    List.of(new GearEffects.ArmorChange(null, 3)), List.of(), List.of())),
                            new SheetGear(UUID.randomUUID(), "Svärd", false, null,
                                    new WeaponStats("1T8", "Svärd", 12, 9))));

            SheetData back = column.read(column.write(data));

            assertThat(back).isEqualTo(data);
            assertThat(back.gear().get(1).effects()).isEqualTo(GearEffects.NONE);
            assertThat(back.gear()).extracting(SheetGear::hasWeaponStats).containsExactly(false, true);
            assertThat(column.write(data)).doesNotContain("hasWeaponStats");
            assertThat(data.withGear(List.of()).skills()).hasSize(1);
        }

        @Test
        void nothingIsStoredAsNull_andNullIsNothing() {
            assertThat(column.write(SheetData.EMPTY)).isNull();
            assertThat(column.write(new SheetData(Map.of(), List.of(), null))).isNull();
            assertThat(column.write(null)).isNull();
            assertThat(column.read(null)).isEqualTo(SheetData.EMPTY);
            assertThat(column.read(" ")).isEqualTo(SheetData.EMPTY);
        }

        @Test
        void valuesItDoesNotKnowAreIgnoredAndMissingNumbersAreZero() {
            assertThat(column.read(
                    "{\"skills\": [{\"name\": \"Smyga\", \"value\": 14, \"base\": \"SMI\"}], \"later\": 1}").skills())
                    .containsExactly(new SkillValue("Smyga", 14, 0, 0));
        }

        @Test
        void changingTheSkillsKeepsTheFields_andTheOtherWayAround() {
            SheetData data = new SheetData(Map.of("ras", "Alv"), List.of(new SkillValue("Smyga", 14, 0, 0)), null);

            assertThat(data.withSkills(List.of()).fields()).isEqualTo(Map.of("ras", "Alv"));
            assertThat(data.withFields(Map.of()).skills()).containsExactly(new SkillValue("Smyga", 14, 0, 0));
            assertThat(data.withSkills(List.of()).withFields(null).holdsNothing()).isTrue();
        }

        @Test
        void theResourcesAreKeptByTheirIds_andASheetWithOnlyResourcesHoldsSomething() {
            UUID magic = UUID.randomUUID();
            UUID slots = UUID.randomUUID();
            SheetData data = SheetData.EMPTY.withResources(Map.of(magic, new ResourceValue(7, null),
                    slots, new ResourceValue(null, 4)));

            String json = column.write(data);

            assertThat(json).contains("\"" + magic + "\":{\"current\":7}");
            assertThat(column.read(json)).isEqualTo(data);
            assertThat(data.holdsNothing()).isFalse();
            assertThat(data.withResources(Map.of()).holdsNothing()).isTrue();
            assertThat(data.withSkills(List.of(new SkillValue("Smyga", 14, 0, 0))).resources()).hasSize(2);
        }
    }

    @Nested
    class WeaponStatsColumn {

        private final JsonColumn<WeaponStats> column = JsonColumn.WEAPON;

        @Test
        void weaponsAreKeptAsJsonWithoutTheirEmptyValuesAndGearThatIsNoWeaponAsNull() {
            WeaponStats sword = new WeaponStats(" 1T8 ", "", 12, 7);
            String json = column.write(sword);
            assertThat(json).isEqualTo("{\"damage\":\"1T8\",\"durabilityMax\":12,\"durability\":7}");
            assertThat(column.read(json)).isEqualTo(new WeaponStats("1T8", null, 12, 7));
            assertThat(column.write(null)).isNull();
            assertThat(column.read(null)).isNull();
        }

        @Test
        void aWeaponsTypeIsKeptInLowerCase_andOneItDoesNotKnowReadsAsNone() {
            String json = column.write(new WeaponStats("1T6", "Kortbåge", null, null, WeaponType.RANGED));
            assertThat(json).isEqualTo("{\"damage\":\"1T6\",\"skill\":\"Kortbåge\",\"type\":\"ranged\"}");
            assertThat(column.read(json).type()).isEqualTo(WeaponType.RANGED);
            assertThat(column.read("{\"type\": \"Thrown\"}").type()).isEqualTo(WeaponType.THROWN);
            assertThat(column.read("{\"damage\": \"1T4\", \"type\": \"siege\"}"))
                    .isEqualTo(new WeaponStats("1T4", null, null, null));
            assertThat(new WeaponStats("1T8", null, 12, 12, WeaponType.MELEE).withDurability(3).type())
                    .isEqualTo(WeaponType.MELEE);
        }

        @Test
        void valuesItDoesNotKnowAreIgnored() {
            assertThat(column.read("{\"skill\": \"Svärd\", \"range\": 50}"))
                    .isEqualTo(new WeaponStats(null, "Svärd", null, null));
        }

        @Test
        void gearIsSentWithItsWeaponValuesFlat() {
            String json = JsonMapper.builder().build().writeValueAsString(new GearDto(UUID.randomUUID(), "Axe", true,
                    null, null, null, true, "2D6", 3, 20, "Axes"));
            assertThat(json).contains("\"damage\":\"2D6\"", "\"durability\":3", "\"durabilityMax\":20",
                    "\"skill\":\"Axes\"").doesNotContain("weaponStats", "\"effects\"");
            assertThat(JsonMapper.builder().build().writeValueAsString(new GearDto(null, "Spear", null, null, null,
                    null, true, "1T10", null, null, null, WeaponType.THROWN))).contains("\"weaponType\":\"thrown\"");
        }
    }

    @Nested
    class OtherColumns {

        @Test
        void gearWithoutEffectsIsWrittenAsNone_andReadBackSo() {
            String none = JsonColumn.GEAR_EFFECTS.write(null);

            assertThat(none).isEqualTo(JsonColumn.GEAR_EFFECTS.write(GearEffects.NONE));
            assertThat(JsonColumn.GEAR_EFFECTS.read(none)).isEqualTo(GearEffects.NONE);
            assertThat(JsonColumn.GEAR_EFFECTS.read(null)).isEqualTo(GearEffects.NONE);
        }

        @Test
        void noLightAndNoLayoutStayNull() {
            assertThat(JsonColumn.LIGHT.write(null)).isNull();
            assertThat(JsonColumn.LIGHT.read(" ")).isNull();
            assertThat(JsonColumn.LAYOUT.write(null)).isNull();
            assertThat(JsonColumn.LAYOUT.read(null)).isNull();
        }

        @Test
        void aLightIsKeptAsItIs() {
            Light light = new Light(6, "#ffcc88", 0.8, true, false);

            assertThat(JsonColumn.LIGHT.read(JsonColumn.LIGHT.write(light))).isEqualTo(light);
            assertThat(JsonColumn.LIGHT.read("{\"range\": 4, \"intensity\": 1, \"shadows\": true, \"lit\": true, "
                    + "\"later\": 1}")).isEqualTo(new Light(4, null, 1, true, true));
        }
    }
}
