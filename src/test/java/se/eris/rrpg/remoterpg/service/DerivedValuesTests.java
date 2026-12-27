package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DerivedValuesTests {

    private static final String SKADEBONUS =
            "$STY + $STO <= 16 ? '-T4' : $STY + $STO <= 25 ? '' : $STY + $STO <= 30 ? '+T4' : '+T6'";

    /** The test copy of the bundled Drakar & Demoner system. */
    private static final java.nio.file.Path DRAKAR =
            java.nio.file.Path.of("src", "test", "resources", "data", "Drakar & Demoner");
    /** The test copy of the bundled Dungeons & Dragons 5E system. */
    private static final java.nio.file.Path DND =
            java.nio.file.Path.of("src", "test", "resources", "data", "Dungeons & Dragons 5E");

    private final UUID session = UUID.randomUUID();
    private final CampaignStat sty = new CampaignStat(session, "Styrka", "STY", 0);
    private final CampaignStat sto = new CampaignStat(session, "Storlek", "STO", 1);
    private final CampaignStat kar = new CampaignStat(session, "Karisma", "KAR", 2);
    private final List<CampaignStat> stats = List.of(sty, sto, kar);

    private CharacterSheet sheet(int styValue, int styModifier, int stoValue) {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), session);
        sheet.getStats().add(new CharacterSheet.StatValue(sty.getId(), styValue, styModifier));
        sheet.getStats().add(new CharacterSheet.StatValue(sto.getId(), stoValue, 0));
        return sheet;
    }

    private static DerivedValue derived(String name, String formula) {
        return new DerivedValue(name, "weapons", formula);
    }

    private List<CharacterSheetDto.Value> of(CharacterSheet sheet, DerivedValue... derived) {
        return withoutTables(List.of(derived), stats, List.of(), sheet);
    }

    /** The sheet's derived values when the campaign has no tables project, as the sheets work them out then. */
    private static List<CharacterSheetDto.Value> withoutTables(List<DerivedValue> derived, List<CampaignStat> stats,
                                                               List<SheetField> fields, CharacterSheet sheet) {
        return DerivedValues.of(derived, stats, fields, sheet, () -> {
            throw new IllegalArgumentException("The campaign has no tables project");
        });
    }

    @Nested
    class WorkingOut {

        @ParameterizedTest(name = "STY {0} + STO {1} gives [{2}]")
        @CsvSource(value = {"8|8|-T4", "10|15|''", "13|13|+T4", "16|15|+T6"}, delimiter = '|')
        void theSkadebonusOfTheStats(int styValue, int stoValue, String expected) {
            assertThat(of(sheet(styValue, 0, stoValue), derived("Skadebonus", SKADEBONUS)))
                    .containsExactly(new CharacterSheetDto.Value("Skadebonus", "weapons", expected, null));
        }

        @Test
        void aTemporaryModifierCounts() {
            assertThat(of(sheet(16, -4, 14), derived("Skadebonus", SKADEBONUS)).getFirst().value()).isEqualTo("+T4");
        }

        @Test
        void onlyGearThatIsOnCounts() {
            CharacterSheet sheet = sheet(13, 0, 13);
            GearEffects strong = new GearEffects(List.of(), List.of(new GearEffects.StatChange(sty.getId(), 5)),
                    List.of());
            sheet.setGear(List.of(new se.eris.rrpg.remoterpg.domain.SheetGear(UUID.randomUUID(), "Belt", true, strong),
                    new se.eris.rrpg.remoterpg.domain.SheetGear(UUID.randomUUID(), "Ring", false, strong)));

            assertThat(of(sheet, derived("STY", "$STY")).getFirst().value()).isEqualTo("18");
        }

        @Test
        void numbersPrintWithoutDecimals() {
            assertThat(of(sheet(13, 0, 12), derived("Half", "($STY + $STO) / 2"), derived("Whole", "$STY * 2")))
                    .extracting(CharacterSheetDto.Value::value).containsExactly("12.5", "26");
        }

        @Test
        void aStatTheSheetHasNoValueForIsAnError() {
            CharacterSheetDto.Value value = of(sheet(13, 0, 12), derived("Charm", "$KAR + 1")).getFirst();

            assertThat(value.value()).isNull();
            assertThat(value.error()).contains("KAR");
        }

        @Test
        void diceAreAnError() {
            assertThat(of(sheet(13, 0, 12), derived("Random", "d(6) + $STY")).getFirst().error())
                    .isEqualTo("A derived value cannot roll dice");
        }

        @Test
        void eachFormulaHasItsOwnScope() {
            assertThat(of(sheet(13, 0, 12), derived("A", "x=$STY"), derived("B", "$x")))
                    .extracting(CharacterSheetDto.Value::value, CharacterSheetDto.Value::name)
                    .containsExactly(org.assertj.core.groups.Tuple.tuple("13", "A"),
                            org.assertj.core.groups.Tuple.tuple(null, "B"));
        }

        @Test
        void noDerivedValuesGiveNone() {
            assertThat(withoutTables(List.of(), stats, List.of(), sheet(1, 0, 1))).isEmpty();
        }
    }

    @Nested
    class WithTables {

        private final List<se.eris.rrpg.remoterpg.generator.engine.table.Table> tables = List.of(
                se.eris.rrpg.remoterpg.generator.TableJson.class.cast(json("""
                        {"name": "skadebonus", "type": "range", "value": "$value", "entries": [
                          {"range": "*-16", "result": "-T4"},
                          {"range": "17-25", "result": ""},
                          {"range": "26-30", "result": "+T4", "attributes": {"steg": ["2"]}},
                          {"range": "*", "result": "+${floor(($value - 21) / 10)}T6"}
                        ]}""")).toModel(),
                se.eris.rrpg.remoterpg.generator.TableJson.class.cast(json("""
                        {"name": "slump", "entries": [{"result": "a"}, {"result": "b"}]}""")).toModel(),
                se.eris.rrpg.remoterpg.generator.TableJson.class.cast(json("""
                        {"name": "bonus", "entries": [{"result": "+T4"}]}""")).toModel(),
                se.eris.rrpg.remoterpg.generator.TableJson.class.cast(json("""
                        {"name": "band", "entries": [{"result": "a band", "forms": {"orc.yaml": "d4()"}}]}""")).toModel(),
                se.eris.rrpg.remoterpg.generator.TableJson.class.cast(json("""
                        {"name": "enda", "entries": [{"result": "no", "weight": 0}, {"result": "yes", "weight": 3}]}"""))
                        .toModel(),
                se.eris.rrpg.remoterpg.generator.TableJson.class.cast(json("""
                        {"name": "rörlig", "type": "range", "entries": [{"range": "*", "result": "${7 + $[just]}"}],
                         "subTables": [{"name": "just", "entries": [
                           {"result": "1", "weight": 0, "weightMods": {"${$ras == 'Alv'}": "=1"}},
                           {"result": "0", "fallback": true}]}]}""")).toModel(),
                se.eris.rrpg.remoterpg.generator.TableJson.class.cast(json("""
                        {"name": "ojämn", "type": "range", "entries": [{"range": "*", "result": "${7 + $[slump2]}"}],
                         "subTables": [{"name": "slump2", "entries": [{"result": "1"}, {"result": "2"}]}]}"""))
                        .toModel());

        private static Object json(String text) {
            return tools.jackson.databind.json.JsonMapper.builder().build()
                    .readValue(text, se.eris.rrpg.remoterpg.generator.TableJson.class);
        }

        private List<CharacterSheetDto.Value> of(CharacterSheet sheet, String formula) {
            return DerivedValues.of(List.of(derived("Skadebonus", formula)), stats, List.of(), sheet, () -> tables);
        }

        @ParameterizedTest(name = "STY {0} + STO {1} gives [{2}]")
        @CsvSource(value = {"8|8|-T4", "10|15|''", "13|13|+T4", "16|15|+1T6", "25|26|+3T6"}, delimiter = '|')
        void aRangeTableGivesTheValue(int styValue, int stoValue, String expected) {
            assertThat(of(sheet(styValue, 0, stoValue), "$[skadebonus value=$STY+$STO]").getFirst().value())
                    .isEqualTo(expected);
        }

        @Test
        void theFormsOfARowAreLeftAlone() {
            assertThat(of(sheet(13, 0, 12), "$[band]").getFirst().value()).isEqualTo("a band");
        }

        @Test
        void aVariableTheTableNeedsAndIsNotGivenIsToldWithTheTable() {
            assertThat(of(sheet(13, 0, 12), "$[skadebonus]").getFirst().error())
                    .isEqualTo("The table skadebonus needs the variable value");
        }

        /**
         * Drakar & Demoner's skadebonus, with the formula of its campaign settings: in {@code text(...)} a modifier
         * keeps its sign, so a sheet's {@code 1T8+2{skadebonus}} reads 1T8+2+1.
         */
        @ParameterizedTest(name = "STY {0} + STO {1} gives [{2}]")
        @CsvSource(value = {"13|13|''", "14|13|+1", "15|14|+1", "15|15|+T2", "40|40|+2T6", "50|51|+4T6", "70|71|+5T6"},
                delimiter = '|')
        void theBundledSkadebonus(int styValue, int stoValue, String expected) throws Exception {
            assertThat(DerivedValues.of(List.of(derived("Skadebonus", bundledFormula(DRAKAR, "skadebonus"))),
                    stats, List.of(), sheet(styValue, 0, stoValue), () -> bundledTable(DRAKAR, "skadebonus")).getFirst().value())
                    .isEqualTo(expected);
        }

        /**
         * Drakar & Demoner's förflyttning, with the formula of its campaign settings: SMI + FYS + STO looked up in the
         * table, then the race's adjustment from the sheet's {@code ras} field (none, or a race without one: 0).
         */
        @ParameterizedTest(name = "SMI {0} + FYS {1} + STO {2}, ras [{3}] gives {4}")
        @CsvSource(value = {"10|10|10||10", "10|10|10|Alv|11", "10|10|10|Dvärg|8", "4|4|3|Människa|7",
                "7|7|6|Anka|6", "31|31|31|Halvlängdsman|15", "34|34|34||18"}, delimiter = '|')
        void theBundledFörflyttning(int smiValue, int fysValue, int stoValue, String ras, String expected)
                throws Exception {
            CampaignStat smi = new CampaignStat(session, "Smidighet", "SMI", 3);
            CampaignStat fys = new CampaignStat(session, "Fysik", "FYS", 4);
            CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), session);
            sheet.getStats().add(new CharacterSheet.StatValue(smi.getId(), smiValue, 0));
            sheet.getStats().add(new CharacterSheet.StatValue(fys.getId(), fysValue, 0));
            sheet.getStats().add(new CharacterSheet.StatValue(sto.getId(), stoValue, 0));
            if (ras != null) {
                sheet.setData(se.eris.rrpg.remoterpg.domain.SheetData.EMPTY.withFields(java.util.Map.of("ras", ras)));
            }

            assertThat(DerivedValues.of(List.of(derived("Förflyttning", bundledFormula(DRAKAR, "förflyttning"))),
                    List.of(smi, fys, sto), List.of(), sheet, () -> bundledTable(DRAKAR, "förflyttning")).getFirst().value())
                    .isEqualTo(expected);
        }

        /** Dungeons & Dragons 5E's ability modifiers, with the formulas of its campaign settings: signed, +0 at 10 and 11. */
        @ParameterizedTest(name = "STR {0} gives {1}")
        @CsvSource({"1, -5", "8, -1", "9, -1", "10, +0", "11, +0", "12, +1", "16, +3", "20, +5", "30, +10"})
        void theBundledAbilityModifiers(int score, String expected) throws Exception {
            assertThat(dnd(Map.of("STR", score), Map.of(), "STR mod")).isEqualTo(expected);
        }

        /** Each of Dungeons & Dragons 5E's modifiers reads its own ability, and Initiative the DEX modifier. */
        @ParameterizedTest(name = "{0}")
        @CsvSource({"STR mod, STR", "DEX mod, DEX", "CON mod, CON", "INT mod, INT", "WIS mod, WIS", "CHA mod, CHA",
                "Initiative, DEX"})
        void eachBundledModifierReadsItsAbility(String value, String ability) throws Exception {
            Map<String, Integer> scores = new java.util.HashMap<>();
            for (String a : DND_ABILITIES) {
                scores.put(a, 8);
            }
            scores.put(ability, 16);
            assertThat(dnd(scores, Map.of(), value)).isEqualTo("+3");
        }

        /** Dungeons & Dragons 5E's proficiency bonus by the sheet's level; a sheet without one counts as level 1. */
        @ParameterizedTest(name = "level [{0}] gives {1}")
        @CsvSource(value = {"|+2", "1|+2", "4|+2", "5|+3", "8|+3", "9|+4", "13|+5", "16|+5", "17|+6", "20|+6"},
                delimiter = '|')
        void theBundledProficiencyBonus(String level, String expected) throws Exception {
            assertThat(dnd(Map.of(), level == null ? Map.of() : Map.of("level", level), "Proficiency bonus"))
                    .isEqualTo(expected);
        }

        /**
         * Dungeons & Dragons 5E's spell attack bonus and save DC: the proficiency bonus and the modifier of the sheet's
         * spellcasting ability (plus 8 for the DC); nothing for a sheet without one.
         */
        @ParameterizedTest(name = "spellcasting [{0}] gives {1} and DC {2}")
        @CsvSource(value = {"WIS|+6|14", "INT|+2|10", "CHA|+4|12", "|''|''"}, delimiter = '|')
        void theBundledSpellcasting(String ability, String attack, String dc) throws Exception {
            Map<String, Integer> scores = Map.of("INT", 8, "WIS", 16, "CHA", 12);
            Map<String, String> fields = ability == null
                    ? Map.of("level", "5")
                    : Map.of("level", "5", "spellcasting", ability);

            assertThat(dnd(scores, fields, "Spell attack bonus")).isEqualTo(attack);
            assertThat(dnd(scores, fields, "Spell save DC")).isEqualTo(dc);
        }

        private static final List<String> DND_ABILITIES = List.of("STR", "DEX", "CON", "INT", "WIS", "CHA");

        /** The bundled Dungeons & Dragons 5E value of a sheet with these ability scores and attributes. */
        private String dnd(Map<String, Integer> scores, Map<String, String> fields, String name) throws Exception {
            List<CampaignStat> abilities = new java.util.ArrayList<>();
            CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), session);
            for (String ability : DND_ABILITIES) {
                CampaignStat stat = new CampaignStat(session, ability, ability, abilities.size());
                abilities.add(stat);
                sheet.getStats().add(new CharacterSheet.StatValue(stat.getId(), scores.getOrDefault(ability, 10), 0));
            }
            sheet.setData(se.eris.rrpg.remoterpg.domain.SheetData.EMPTY.withFields(fields));
            List<SheetField> attributes = List.of(
                    new SheetField("level", "Level", List.of(), SheetField.Type.NUMBER),
                    new SheetField("spellcasting", "Spellcasting Ability", List.of("INT", "WIS", "CHA")));
            CharacterSheetDto.Value value = withoutTables(List.of(derived(name, bundledFormula(DND, name))), abilities,
                    attributes, sheet).getFirst();
            assertThat(value.error()).as(name).isNull();
            return value.value();
        }

        /** A system's bundled table, from its file in the system's {@code tables} folder. */
        private static List<se.eris.rrpg.remoterpg.generator.engine.table.Table> bundledTable(
                java.nio.file.Path system, String name) {
            try {
                String table = java.nio.file.Files.readString(system.resolve("tables").resolve(name + ".json"));
                return List.of(tools.jackson.databind.json.JsonMapper.builder().build()
                        .readValue(table, se.eris.rrpg.remoterpg.generator.TableJson.File.class).table().toModel());
            } catch (java.io.IOException e) {
                throw new java.io.UncheckedIOException(e);
            }
        }

        /** The formula of a derived value in a system's campaign settings file. */
        @SuppressWarnings("unchecked")
        private static String bundledFormula(java.nio.file.Path system, String name) throws Exception {
            java.util.Map<String, Object> settings = new org.yaml.snakeyaml.Yaml()
                    .load(java.nio.file.Files.readString(system.resolve("campaign settings.yaml")));
            java.util.Map<String, Object> derived =
                    (java.util.Map<String, Object>) ((java.util.Map<String, Object>) settings.get("derived values"))
                            .get(name);
            return (String) derived.get("formula");
        }

        @Test
        void aTemporaryModifierCountsInTheRoll() {
            assertThat(of(sheet(16, -3, 15), "$[skadebonus value=$STY+$STO]").getFirst().value()).isEqualTo("+T4");
        }

        @Test
        void anAttributeOfTheRollAndExpressionsAroundIt() {
            assertThat(of(sheet(13, 0, 13), "$[skadebonus.steg value=$STY+$STO]").getFirst().value()).isEqualTo("2");
            assertThat(of(sheet(13, 0, 13), "'Steg ' + ($[skadebonus.steg value=$STY+$STO] + 1)").getFirst().value())
                    .isEqualTo("Steg 3");
        }

        @Test
        void aTableWithOnlyOnePossibleRowGivesItWithoutRolling() {
            assertThat(of(sheet(13, 0, 13), "$[bonus]").getFirst().value()).isEqualTo("+T4");
            assertThat(of(sheet(13, 0, 13), "$[enda]").getFirst().value()).isEqualTo("yes");
        }

        @Test
        void aRowsExpressionRollsItsSubTable_whenItHasOnlyOnePossibleRow() {
            assertThat(of(sheet(13, 0, 13), "$[rörlig value=$STY]").getFirst().value()).isEqualTo("7");
            assertThat(of(sheet(13, 0, 13), "$[rörlig value=$STY, ras='Alv']").getFirst().value()).isEqualTo("8");
            assertThat(of(sheet(13, 0, 13), "$[ojämn value=$STY]").getFirst().error())
                    .isEqualTo("A derived value cannot roll dice");
        }

        @Test
        void aSheetFieldIsReadAsText_withAFallbackWhenTheSheetHasNone() {
            CharacterSheet alv = sheet(13, 0, 13);
            alv.setData(se.eris.rrpg.remoterpg.domain.SheetData.EMPTY.withFields(java.util.Map.of("ras", "Alv")));
            CharacterSheet none = sheet(13, 0, 13);

            assertThat(of(alv, "$[rörlig value=$STY, ras=$ras ?? '']").getFirst().value()).isEqualTo("8");
            assertThat(of(none, "$[rörlig value=$STY, ras=$ras ?? '']").getFirst().value()).isEqualTo("7");
            assertThat(of(alv, "$ras").getFirst().value()).isEqualTo("Alv");
            // without a fallback, a sheet without the field cannot work it out
            assertThat(of(none, "$ras").getFirst().error()).contains("ras");
        }

        @ParameterizedTest(name = "syn {0}: {1} gives {2}")
        @CsvSource(value = {"+2|$STY + $syn|15", "-3|$STY + $syn|10", "1.5|$syn * 2|3", "+2|$syn ?? 0|2",
                "|$STY + ($syn ?? 0)|13", "+2|$syn == 2 ? 'sharp' : 'dull'|sharp",
                "+2|$[rörlig value=$syn + 3]|7"}, delimiter = '|')
        void aNumberAttributeIsANumber(String syn, String formula, String expected) {
            SheetField number = new SheetField("syn", null, null, SheetField.Type.NUMBER);
            CharacterSheet sheet = sheet(13, 0, 13);
            if (syn != null) {
                sheet.setData(se.eris.rrpg.remoterpg.domain.SheetData.EMPTY.withFields(java.util.Map.of("syn", syn)));
            }

            assertThat(DerivedValues.of(List.of(derived("Syn", formula)), stats, List.of(number), sheet, () -> tables)
                    .getFirst().value()).isEqualTo(expected);
        }

        @Test
        void aTextAttributeOfDigitsIsText() {
            CharacterSheet sheet = sheet(13, 0, 13);
            sheet.setData(se.eris.rrpg.remoterpg.domain.SheetData.EMPTY.withFields(java.util.Map.of("syn", "+2")));

            assertThat(DerivedValues.of(List.of(derived("Syn", "$STY + $syn")), stats,
                    List.of(new SheetField("syn", null, null)), sheet, () -> tables).getFirst().value())
                    .isEqualTo("13+2");
        }

        @Test
        void aTableThatRollsDiceIsAnError() {
            assertThat(of(sheet(13, 0, 13), "$[slump]").getFirst().error()).isEqualTo("A derived value cannot roll dice");
        }

        @Test
        void anUnknownTableIsAnError() {
            assertThat(of(sheet(13, 0, 13), "$[ingen]").getFirst().error()).contains("ingen");
        }

        /**
         * The variables of one tag, each worked out before the table is rolled, stop once the time is up: on a clock
         * that moves on a nanosecond each time it is read, as time goes by while the work goes on.
         */
        @Test
        void aRollsVariablesStopOnceItsTimeIsUp() {
            String manyVariables = "$[bonus " + java.util.stream.IntStream.rangeClosed(1, 30)
                    .mapToObj(i -> "v" + i + "=" + i).collect(java.util.stream.Collectors.joining(", ")) + "]";
            java.util.concurrent.atomic.AtomicLong clock = new java.util.concurrent.atomic.AtomicLong();

            List<CharacterSheetDto.Value> stopped = DerivedValues.of(List.of(derived("B", manyVariables)), stats, List.of(),
                    sheet(1, 0, 1), () -> tables, new se.eris.rrpg.remoterpg.generator.engine.RollBudget.Output(
                            java.time.Duration.ofNanos(10), clock::incrementAndGet));
            List<CharacterSheetDto.Value> inTime = DerivedValues.of(List.of(derived("B", manyVariables)), stats, List.of(),
                    sheet(1, 0, 1), () -> tables, new se.eris.rrpg.remoterpg.generator.engine.RollBudget.Output(
                            java.time.Duration.ofNanos(1_000), clock::incrementAndGet));

            assertThat(stopped.getFirst().value()).isNull();
            assertThat(stopped.getFirst().error()).isEqualTo(DerivedValues.NOT_IN_TIME);
            assertThat(DerivedValues.notInTime(stopped.getFirst())).isTrue();
            assertThat(inTime.getFirst().value()).isEqualTo("+T4");
        }

        /**
         * Once the time is up, the tables are not asked for (reading a large project takes long), and a value that
         * rolls one is not worked out; one that rolls none still is. Another problem, after the time is up too, is
         * given as it is.
         */
        @Test
        void onceTheTimeIsUpTheTablesAreNotAskedFor() {
            java.util.concurrent.atomic.AtomicLong clock = new java.util.concurrent.atomic.AtomicLong();
            var output = new se.eris.rrpg.remoterpg.generator.engine.RollBudget.Output(java.time.Duration.ofNanos(10),
                    clock::get);
            clock.addAndGet(100);

            List<CharacterSheetDto.Value> values = DerivedValues.of(List.of(derived("A", "$STY"),
                    derived("B", "$[skadebonus value=$STY]"), derived("C", "$NONE + $[skadebonus value=1]")), stats,
                    List.of(), sheet(10, 0, 10), () -> {
                        throw new AssertionError("not asked");
                    }, output);

            assertThat(values).extracting(CharacterSheetDto.Value::value).containsExactly("10", null, null);
            assertThat(values).extracting(CharacterSheetDto.Value::error)
                    .containsExactly(null, DerivedValues.NOT_IN_TIME, values.get(2).error());
            assertThat(values.get(2).error()).isNotEqualTo(DerivedValues.NOT_IN_TIME);
        }

        /** A text refers to a value not worked out for the time or the tables' size when a reference names it. */
        @ParameterizedTest
        @CsvSource(nullValues = "null", value = {
                "1T8{ Late }, true",
                "1T8{early}, false",
                "1T8{late, false",
                "1T8, false",
                "null, false",
                "{other}{LATE}, true",
                "1T8{Large}, true"})
        void refersToNotWorkedOut(String text, boolean refers) {
            List<CharacterSheetDto.Value> values = List.of(
                    new CharacterSheetDto.Value("early", "weapons", "+T4", null),
                    new CharacterSheetDto.Value("Late", "weapons", null, DerivedValues.NOT_IN_TIME),
                    new CharacterSheetDto.Value("Large", "weapons", null,
                            new TablesTooLargeException(3_000_000, 1_048_576).getMessage()),
                    new CharacterSheetDto.Value("other", "weapons", null, "Something else"));
            assertThat(DerivedValues.refersToNotWorkedOut(text, values)).isEqualTo(refers);
            assertThat(DerivedValues.refersToNotWorkedOut(text, values.subList(0, 1))).isFalse();
        }

        @Test
        void withoutTablesARollIsAnError() {
            assertThat(withoutTables(List.of(derived("B", "$[skadebonus value=1]")), stats, List.of(), sheet(1, 0, 1))
                    .getFirst().error()).isEqualTo("The campaign has no tables project");
        }

        @Test
        void theTablesAreOnlyAskedForWhenAFormulaRollsOne() {
            int[] asked = {0};
            DerivedValues.of(List.of(derived("A", "$STY"), derived("B", "$[skadebonus value=$STY]"),
                    derived("C", "$[skadebonus value=$STO]")), stats, List.of(), sheet(10, 0, 10), () -> {
                asked[0]++;
                return tables;
            });
            assertThat(asked[0]).isEqualTo(1);
            DerivedValues.of(List.of(derived("A", "$STY")), stats, List.of(), sheet(10, 0, 10), () -> {
                throw new AssertionError("not asked");
            });
        }

        @Test
        void checkingNeedsTheTablesOfTheProject() {
            Set<String> abbreviations = Set.of("STY", "STO");
            DerivedValues.validate(List.of(derived("B", "$[skadebonus value=$STY+$STO]")), abbreviations,
                    "skadebonus"::equals);
            assertThatThrownBy(() -> DerivedValues.validate(List.of(derived("B", "$[skadebonus value=$STY]")),
                    abbreviations, null)).hasMessage("B: rolls on skadebonus, but the campaign has no tables project");
            assertThatThrownBy(() -> DerivedValues.validate(List.of(derived("B", "$[ingen]")), abbreviations,
                    "skadebonus"::equals)).hasMessage("B: the tables project has no table ingen");
            assertThatThrownBy(() -> DerivedValues.validate(List.of(derived("B", "$[skadebonus value=$KAR]")),
                    abbreviations, "skadebonus"::equals)).hasMessage("B: there is no stat KAR");
            assertThatThrownBy(() -> DerivedValues.validate(List.of(derived("B", "$[no-table]")), abbreviations,
                    "skadebonus"::equals)).hasMessageContaining("is not a roll");
            DerivedValues.validate(List.of(derived("B", "$[whatever]")), abbreviations, DerivedValues.ANY_TABLE);
        }

        @Test
        void aFieldIsReadLikeAStat_andAVariableWithAFallbackMustStillBeOne() {
            Set<String> readable = Set.of("STY", "STO", "ras");
            DerivedValues.validate(List.of(derived("A", "$ras"), derived("B", "$ras ?? 'Människa'"),
                    derived("C", "$[skadebonus value=$STY, ras=$ras ?? '']")), readable, "skadebonus"::equals);
            assertThatThrownBy(() -> DerivedValues.validate(List.of(derived("D", "$rsa ?? ''")), readable, null))
                    .hasMessage("D: there is no stat or attribute rsa");
        }
    }

    @Nested
    class Checking {

        private final Set<String> abbreviations = Set.of("STY", "STO");

        @Test
        void goodValuesPass() {
            DerivedValues.validate(List.of(derived("Skadebonus", SKADEBONUS),
                    new DerivedValue("Half STO", "stats", "1 / $STO"),
                    new DerivedValue("Hidden", DerivedValue.NO_SECTION, "$STO")), abbreviations, null);
        }

        @ParameterizedTest(name = "{0}")
        @CsvSource(value = {
                "no name|| weapons|$STY|Every derived value needs a name",
                "bad section|A|armor|$STY|the section is one of stats, skills, hp, gear, weapons, none, not armor",
                "no formula|A|weapons| |A needs a formula",
                "bad formula|A|weapons|$STY +|A: ",
                "unknown stat|A|weapons|$STY + $KAR|A: there is no stat KAR",
                "case sensitive|A|weapons|$sty|A: there is no stat sty",
                "dice|A|weapons|d(6)|A: a derived value cannot roll dice"}, delimiter = '|')
        void badValuesAreTold(String what, String name, String section, String formula, String message) {
            assertThatThrownBy(() -> DerivedValues.validate(List.of(
                    new DerivedValue(name, section == null ? null : section.strip(), formula)), abbreviations, null))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining(message);
        }

        @Test
        void namesAreUniqueIgnoringCase() {
            assertThatThrownBy(() -> DerivedValues.validate(List.of(derived("Bonus", "$STY"),
                    derived("bonus ", "$STO")), abbreviations, null))
                    .hasMessage("There are two derived values called bonus");
        }

        @Test
        void thereIsALimit() {
            List<DerivedValue> many = java.util.stream.IntStream.rangeClosed(0, DerivedValues.MAX_VALUES)
                    .mapToObj(i -> derived("V" + i, "$STY")).toList();

            assertThatThrownBy(() -> DerivedValues.validate(many, abbreviations, null))
                    .hasMessageContaining("at most");

        }

        @Test
        void storedValuesAreTrimmed() {
            assertThat(DerivedValues.cleaned(List.of(new DerivedValue(" Bonus ", "weapons", " $STY "))))
                    .containsExactly(new DerivedValue("Bonus", "weapons", "$STY"));
        }
    }

    @Nested
    class FillIn {

        private final List<CharacterSheetDto.Value> values = List.of(
                new CharacterSheetDto.Value("skadebonus", "weapons", "+T4", null),
                new CharacterSheetDto.Value("Förflyttning", "stats", "10", null),
                new CharacterSheetDto.Value("dold", "none", "+T6", null),
                new CharacterSheetDto.Value("ingen", "weapons", "", null),
                new CharacterSheetDto.Value("trasig", "weapons", null, "There is no stat STY"),
                new CharacterSheetDto.Value("dollar", "weapons", "$1\\", null));

        @ParameterizedTest
        @CsvSource(delimiter = '|', quoteCharacter = '"', value = {
                "1T8+2{skadebonus}                  | 1T8+2+T4",
                "1T8+2{dold}                        | 1T8+2+T6",
                "1T8+2{ingen}                       | 1T8+2",
                "{ SKADEBONUS } och {förflyttning}  | +T4 och 10",
                "1T8{okänd}                         | 1T8{okänd}",
                "1T8{trasig}                        | 1T8{trasig}",
                "${skadebonus}                      | ${skadebonus}",
                "{skadebonus}{skadebonus}           | +T4+T4",
                "{dollar}                           | $1\\",
                "{}                                 | {}",
                "no reference                       | no reference",
        })
        void fillsInTheValuesOfTheReferencesItKnows(String text, String shown) {
            assertThat(DerivedValues.fillIn(text, values)).isEqualTo(shown);
            assertThat(DerivedValues.hasReference(text)).isEqualTo(!text.equals("${skadebonus}")
                    && !text.equals("{}") && !text.equals("no reference"));
        }

        @Test
        void leavesAReferenceToALongValueAsWritten() {
            String fits = "x".repeat(DerivedValues.MAX_FILLED_IN);
            List<CharacterSheetDto.Value> texts = List.of(new CharacterSheetDto.Value("fits", "stats", fits, null),
                    new CharacterSheetDto.Value("long", "stats", fits + "x", null));

            assertThat(DerivedValues.fillIn("{fits} {long}", texts)).isEqualTo(fits + " {long}");
        }

        @Test
        void leavesTheTextAsItIsWithoutValuesOrText() {
            assertThat(DerivedValues.fillIn(null, values)).isNull();
            assertThat(DerivedValues.fillIn("1T8{skadebonus}", List.of())).isEqualTo("1T8{skadebonus}");
        }
    }
}
