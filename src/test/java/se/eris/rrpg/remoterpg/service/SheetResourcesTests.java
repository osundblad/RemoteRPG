package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.CharacterSheet;
import se.eris.rrpg.remoterpg.domain.GearEffects;
import se.eris.rrpg.remoterpg.domain.Resource;
import se.eris.rrpg.remoterpg.domain.ResourceValue;
import se.eris.rrpg.remoterpg.domain.Rest;
import se.eris.rrpg.remoterpg.domain.SheetField;
import se.eris.rrpg.remoterpg.domain.SheetGear;
import se.eris.rrpg.remoterpg.dto.ResourceDto;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SheetResourcesTests {

    private final UUID session = UUID.randomUUID();
    private final CampaignStat pow = new CampaignStat(session, "Power", "POW", 0);
    private final List<CampaignStat> stats = List.of(pow);
    private static final Set<String> READABLE = Set.of("POW", "level");

    private static Resource fixed(String name, Integer max) {
        return new Resource(UUID.randomUUID(), name, max, null, false, false, null, false, false);
    }

    private static Resource formula(String name, String formula) {
        return new Resource(UUID.randomUUID(), name, null, formula, false, false, null, false, false);
    }

    private static Resource own(String name) {
        return new Resource(UUID.randomUUID(), name, null, null, true, false, null, false, false);
    }

    private CharacterSheet sheet(int powValue, int powModifier) {
        CharacterSheet sheet = new CharacterSheet(UUID.randomUUID(), session);
        sheet.getStats().add(new CharacterSheet.StatValue(pow.getId(), powValue, powModifier));
        return sheet;
    }

    private static CampaignRules rules(Resource... resources) {
        return CampaignRules.DEFAULT.withResources(List.of(resources));
    }

    @Nested
    class OnASheet {

        @Test
        void aFixedMaximumStartsFull() {
            Resource arrows = fixed("Inspiration", 1);

            assertThat(SheetResources.of(rules(arrows), stats, sheet(10, 0), true))
                    .containsExactly(new ResourceDto(arrows.id(), "Inspiration", 1, 1, null));
        }

        @Test
        void aFormulaReadsTheStatsAsTheSheetShowsThem() {
            Resource mp = formula("Magic points", "$POW");
            CharacterSheet sheet = sheet(13, -2);
            sheet.setGear(List.of(new SheetGear(UUID.randomUUID(), "Amulet", true,
                    new GearEffects(List.of(), List.of(new GearEffects.StatChange(pow.getId(), 3)), List.of()))));

            assertThat(SheetResources.of(rules(mp), stats, sheet, true))
                    .containsExactly(new ResourceDto(mp.id(), "Magic points", 14, 14, null));
        }

        @Test
        void aFormulaIsRoundedDownAndKeptFrom0To999() {
            assertThat(SheetResources.of(rules(formula("Half", "$POW / 2")), stats, sheet(13, 0), true).getFirst()
                    .max()).isEqualTo(6);
            assertThat(SheetResources.of(rules(formula("Much", "$POW * 1000")), stats, sheet(13, 0), true).getFirst()
                    .max()).isEqualTo(Resource.MOST);
            assertThat(SheetResources.of(rules(formula("None", "0 - $POW")), stats, sheet(13, 0), true).getFirst()
                    .max()).isZero();
        }

        @Test
        void aFormulaTheSheetCannotWorkOutHasNoMaximumButWhy() {
            ResourceDto shown = SheetResources.of(rules(formula("Magic points", "$POW")), stats, null, true)
                    .getFirst();

            assertThat(shown.max()).isNull();
            assertThat(shown.current()).isZero();
            assertThat(shown.error()).isNotBlank();
        }

        @Test
        void aFormulaGivingTextHasNoMaximum() {
            ResourceDto shown = SheetResources.of(rules(formula("Odd", "'many'")), stats, sheet(10, 0), true)
                    .getFirst();

            assertThat(shown.max()).isNull();
            assertThat(shown.error()).contains("not a number");
        }

        @Test
        void keptValuesCountAndMayBeAboveTheMaximum() {
            Resource bennies = fixed("Bennies", 3);
            CharacterSheet sheet = sheet(10, 0);
            sheet.setResources(Map.of(bennies.id(), new ResourceValue(5, null)));

            assertThat(SheetResources.of(rules(bennies), stats, sheet, true).getFirst().current()).isEqualTo(5);
        }

        @Test
        void aCharacterHasAResourceOfItsOwnMaximumOnlyWithOne() {
            Resource slots = own("Spell slots");
            CharacterSheet caster = sheet(10, 0);
            caster.setResources(Map.of(slots.id(), new ResourceValue(null, 4)));

            assertThat(SheetResources.of(rules(slots), stats, sheet(10, 0), true)).isEmpty();
            assertThat(SheetResources.of(rules(slots), stats, caster, true))
                    .containsExactly(new ResourceDto(slots.id(), "Spell slots", 4, 4, null));
        }

        @Test
        void somethingThatCountsUpStartsEmpty() {
            Resource failed = new Resource(UUID.randomUUID(), "Death saves failed", 3, null, false, false, "Rest",
                    true, false);

            assertThat(SheetResources.of(rules(failed), stats, null, true).getFirst().current()).isZero();
        }

        @Test
        void withoutAMaximumItStartsAt0() {
            assertThat(SheetResources.of(rules(fixed("Arrows", null)), stats, null, true).getFirst())
                    .extracting(ResourceDto::current, ResourceDto::max).containsExactly(0, null);
        }

        @Test
        void npcsHaveNoneOfThePcsOnlyResources() {
            Resource inspiration = new Resource(UUID.randomUUID(), "Inspiration", 1, null, false, true, null, false,
                    true);
            Resource mp = formula("Magic points", "$POW");

            assertThat(SheetResources.of(rules(inspiration, mp), stats, sheet(10, 0), false))
                    .extracting(ResourceDto::name).containsExactly("Magic points");
        }

        @Test
        void sharedAreThoseEverybodySeesOfAPcOnly() {
            Resource bennies = new Resource(UUID.randomUUID(), "Bennies", 3, null, false, false, null, false, true);
            Resource mp = formula("Magic points", "$POW");

            assertThat(SheetResources.shared(rules(bennies, mp), stats, sheet(10, 0), true))
                    .extracting(ResourceDto::name).containsExactly("Bennies");
            assertThat(SheetResources.shared(rules(bennies, mp), stats, sheet(10, 0), false)).isEmpty();
        }
    }

    @Nested
    class Checks {

        private final List<Rest> rests = List.of(new Rest("Short rest", false), new Rest("Long rest", true));

        private List<Resource> checked(Resource... resources) {
            return SheetResources.checked(List.of(resources), rests, READABLE);
        }

        @Test
        void namesAreTrimmedNewOnesGetAnIdAndRestsAreNamedAsTheCampaignWritesThem() {
            Resource written = new Resource(null, "  Magic points ", null, "$POW", false, false, "long REST", false,
                    false);

            Resource checked = checked(written).getFirst();

            assertThat(checked.id()).isNotNull();
            assertThat(checked.name()).isEqualTo("Magic points");
            assertThat(checked.rest()).isEqualTo("Long rest");
        }

        @Test
        void anIdKeepsItsIdButARepeatedOneGetsANewOne() {
            UUID id = UUID.randomUUID();
            List<Resource> checked = checked(
                    new Resource(id, "A", 1, null, false, false, null, false, false),
                    new Resource(id, "B", 1, null, false, false, null, false, false));

            assertThat(checked.getFirst().id()).isEqualTo(id);
            assertThat(checked.get(1).id()).isNotEqualTo(id);
        }

        @Test
        void noneIsNone() {
            assertThat(SheetResources.checked(null, rests, READABLE)).isEmpty();
        }

        @ParameterizedTest(name = "{1}")
        @CsvSource(value = {
                "''|Every resource needs a name",
                "A very long name that goes on and on and on|at most 40 characters",
        }, delimiter = '|')
        void namesAreChecked(String name, String problem) {
            assertThatThrownBy(() -> checked(fixed(name, 1))).hasMessageContaining(problem);
        }

        @Test
        void twoResourcesCannotShareAName() {
            assertThatThrownBy(() -> checked(fixed("Luck", 3), fixed("luck", 3)))
                    .hasMessage("There are two resources called luck");
        }

        @Test
        void aCampaignHasAtMost20() {
            List<Resource> many = new ArrayList<>();
            for (int i = 0; i <= SheetResources.MAX_RESOURCES; i++) {
                many.add(fixed("R" + i, 1));
            }
            assertThatThrownBy(() -> SheetResources.checked(many, rests, READABLE))
                    .hasMessageContaining("at most 20 resources");
        }

        @Test
        void aMaximumIsOneKindOnly() {
            assertThatThrownBy(() -> checked(new Resource(null, "Odd", 3, "$POW", false, false, null, false, false)))
                    .hasMessageContaining("a number, a formula or each character's own");
            assertThatThrownBy(() -> checked(new Resource(null, "Odd", 3, null, true, false, null, false, false)))
                    .hasMessageContaining("a number, a formula or each character's own");
        }

        @ParameterizedTest(name = "{0}")
        @CsvSource({"-1", "1000"})
        void aNumberIsFrom0To999(int max) {
            assertThatThrownBy(() -> checked(fixed("Luck", max))).hasMessageContaining("from 0 to 999");
        }

        @ParameterizedTest(name = "{0}")
        @CsvSource(value = {
                "$STR|there is no stat STR",
                "1d6|cannot roll dice",
                "$[mp]|cannot roll on tables",
                "'many'|must be a number",
        }, delimiter = '|', quoteCharacter = '"')
        void aFormulaIsChecked(String formula, String problem) {
            assertThatThrownBy(() -> checked(formula("Magic points", formula))).hasMessageContaining(problem);
        }

        @Test
        void aFormulaMayReadAttributes() {
            assertThat(checked(formula("Hit dice", "$level ?? 1"))).hasSize(1);
        }

        @Test
        void aFormulaIsAtMost200Characters() {
            String formula = "$POW" + " + 1".repeat(60);
            assertThatThrownBy(() -> checked(formula("Long", formula))).hasMessageContaining("at most 200");
        }

        @Test
        void theRestMustBeOneOfTheCampaigns() {
            assertThatThrownBy(() -> checked(new Resource(null, "Luck", 3, null, false, false, "Nap", false, false)))
                    .hasMessage("Luck: the campaign has no rest called Nap");
        }
    }

    @Nested
    class Rests {

        @Test
        void noneIsTheOneRest() {
            assertThat(SheetResources.checkedRests(null)).isEqualTo(Rest.DEFAULT);
            assertThat(SheetResources.checkedRests(List.of())).isEqualTo(Rest.DEFAULT);
        }

        @Test
        void theirNamesAreTrimmedAndKeptInOrder() {
            assertThat(SheetResources.checkedRests(List.of(new Rest(" Short rest ", null), new Rest("Long rest", true))))
                    .containsExactly(new Rest("Short rest", false), new Rest("Long rest", true));
        }

        @Test
        void eachNeedsANameOfItsOwn() {
            assertThatThrownBy(() -> SheetResources.checkedRests(Collections.singletonList(null)))
                    .hasMessage("Every rest needs a name");
            assertThatThrownBy(() -> SheetResources.checkedRests(List.of(new Rest(" ", false))))
                    .hasMessage("Every rest needs a name");
            assertThatThrownBy(() -> SheetResources.checkedRests(List.of(new Rest("Rest", false),
                    new Rest("rest", true)))).hasMessage("There are two rests called rest");
            assertThatThrownBy(() -> SheetResources.checkedRests(List.of(new Rest("x".repeat(31), false))))
                    .hasMessageContaining("at most 30 characters");
        }

        @Test
        void aCampaignHasAtMostFive() {
            List<Rest> many = new ArrayList<>();
            for (int i = 0; i <= SheetResources.MAX_RESTS; i++) {
                many.add(new Rest("Rest " + i, false));
            }
            assertThatThrownBy(() -> SheetResources.checkedRests(many)).hasMessageContaining("at most 5 rests");
        }
    }

    @Test
    void attributesCanBeReadByAFormula() {
        CampaignRules rules = CampaignRules.DEFAULT
                .withFields(List.of(new SheetField("level", "Level", null, SheetField.Type.NUMBER)))
                .withResources(List.of(formula("Hit dice", "$level ?? 1")));
        CharacterSheet sheet = sheet(10, 0);
        sheet.setData(sheet.getData().withFields(Map.of("level", "4")));

        assertThat(SheetResources.of(rules, stats, sheet, true).getFirst().max()).isEqualTo(4);
        assertThat(SheetResources.of(rules, stats, sheet(10, 0), true).getFirst().max()).isEqualTo(1);
    }
}
