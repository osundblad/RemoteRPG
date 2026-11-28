package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.LastTie;
import se.eris.rrpg.remoterpg.domain.InitiativeRules.Order;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The order of a fight's entries: by value, by the tie-breakers, free entries last among equals, then the last tie. */
class CombatOrderTests {

    /** The entries that have a PC in them, for "PCs first" and "NPCs first". */
    private final Set<CombatEntry> pcs = new java.util.HashSet<>();

    private static InitiativeRules rules(Order order, LastTie lastTie, String... ties) {
        return InitiativeRules.DEFAULT.withOrder(order).withLastTie(lastTie).withTies(List.of(ties));
    }

    private CombatOrder order(InitiativeRules rules) {
        return new CombatOrder(rules, pcs::contains);
    }

    /** An entry of a PC/NPC called {@code name}, with the value and tie-breakers. */
    private static CombatEntry entry(String name, Integer value, Double... ties) {
        CombatEntry entry = new CombatEntry(List.of(UUID.randomUUID()), name);
        entry.setValue(value);
        entry.setTies(new ArrayList<>(Arrays.asList(ties)));
        return entry;
    }

    private static CombatEntry free(String name, Integer value) {
        CombatEntry entry = new CombatEntry(List.of(), name);
        entry.setValue(value);
        return entry;
    }

    private static List<String> names(List<CombatEntry> entries) {
        return entries.stream().map(CombatEntry::getLabel).toList();
    }

    private List<String> sorted(InitiativeRules rules, CombatEntry... entries) {
        List<CombatEntry> list = new ArrayList<>(List.of(entries));
        order(rules).sort(list);
        return names(list);
    }

    /** The bundled systems' presets, as Initiative.md has them. */
    @Nested
    class Presets {

        @Test
        void dungeonsAndDragonsGoesHighestFirst_tiesByDexterity() {
            InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.AS_PLACED, "$DEX");
            assertThat(sorted(rules, entry("Goblin", 12, 14.0), entry("Fighter", 17, 12.0),
                    entry("Rogue", 12, 18.0), entry("Wizard", 9, 10.0)))
                    .containsExactly("Fighter", "Rogue", "Goblin", "Wizard");
        }

        @Test
        void drakarOchDemonerGoesHighestFirst_tiesRolledAgain() {
            InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.ROLL_AGAIN);
            CombatEntry orc = entry("Orch", 14);
            orc.setTieRoll(10);
            CombatEntry hero = entry("Hjälte", 14);
            hero.setTieRoll(900);
            assertThat(sorted(rules, orc, entry("Troll", 8), hero)).containsExactly("Hjälte", "Orch", "Troll");
        }

        @Test
        void runeQuestGoesLowestFirst_yetTiesGoToTheHigherAgility() {
            InitiativeRules rules = rules(Order.LOWEST_FIRST, LastTie.AS_PLACED, "$AGI");
            assertThat(sorted(rules, entry("Troll", 7, 9.0), entry("Duck", 4, 15.0), entry("Hero", 4, 17.0),
                    entry("Broo", 5, 11.0)))
                    .containsExactly("Hero", "Duck", "Broo", "Troll");
        }
    }

    @ParameterizedTest
    @EnumSource(LastTie.class)
    void aValueDecidesBeforeAnyTie(LastTie lastTie) {
        for (Order order : Order.values()) {
            InitiativeRules rules = rules(order, lastTie, "$DEX");
            List<String> expected = order == Order.HIGHEST_FIRST ? List.of("High", "Low") : List.of("Low", "High");
            assertThat(sorted(rules, entry("Low", 3, 18.0), entry("High", 15, 3.0))).as(order + "")
                    .containsExactlyElementsOf(expected);
        }
    }

    @Test
    void theTieBreakersDecideOneAfterTheOther_aMissingOneLast() {
        InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.AS_PLACED, "$DEX", "$INT");
        assertThat(sorted(rules, entry("A", 10, 12.0, 9.0), entry("B", 10, 12.0, 15.0), entry("C", 10, 14.0),
                entry("D", 10, (Double) null, 20.0), entry("E", 10, 12.0)))
                .containsExactly("C", "B", "A", "E", "D");
    }

    @ParameterizedTest
    @EnumSource(LastTie.class)
    void aFreeEntryLosesATie_whateverTheLastTie(LastTie lastTie) {
        CombatEntry lair = free("Lair actions", 20);
        lair.setTieRoll(Integer.MAX_VALUE);
        CombatEntry dragon = entry("Dragon", 20);
        assertThat(sorted(rules(Order.HIGHEST_FIRST, lastTie), lair, dragon)).containsExactly("Dragon",
                "Lair actions");
    }

    @Test
    void pcsFirstAndNpcsFirstDoWhatTheySay() {
        CombatEntry orc = entry("Orc", 12);
        CombatEntry hero = entry("Hero", 12);
        pcs.add(hero);
        assertThat(sorted(rules(Order.HIGHEST_FIRST, LastTie.PCS_FIRST), orc, hero)).containsExactly("Hero", "Orc");
        assertThat(sorted(rules(Order.HIGHEST_FIRST, LastTie.NPCS_FIRST), hero, orc)).containsExactly("Orc", "Hero");
    }

    @Test
    void asPlacedKeepsTheOrderTheEntriesHave_soADragStays() {
        InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.AS_PLACED);
        assertThat(sorted(rules, entry("Second", 12), entry("First", 12), entry("Top", 18)))
                .containsExactly("Top", "Second", "First");
    }

    @Test
    void aTieRolledAgainIsDecidedTheSameWayEachTime() {
        InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.ROLL_AGAIN);
        CombatEntry a = entry("A", 10);
        a.setTieRoll(5);
        CombatEntry b = entry("B", 10);
        b.setTieRoll(7);
        assertThat(sorted(rules, a, b)).containsExactly("B", "A");
        assertThat(sorted(rules, b, a)).containsExactly("B", "A");
    }

    @Test
    void entriesWithoutAValueGoLast_inTheOrderTheyHave() {
        InitiativeRules rules = rules(Order.LOWEST_FIRST, LastTie.AS_PLACED);
        assertThat(sorted(rules, entry("Waiting", null), entry("Slow", 9), entry("Also waiting", null),
                entry("Fast", 2))).containsExactly("Fast", "Slow", "Waiting", "Also waiting");
    }

    @Nested
    class Placing {

        @Test
        void anEntryGoesBeforeTheFirstItGoesBefore_afterThoseItTies() {
            InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.AS_PLACED);
            List<CombatEntry> list = new ArrayList<>(List.of(entry("A", 18), entry("B", 12), entry("C", 5)));
            order(rules).place(list, entry("New", 12));
            assertThat(names(list)).containsExactly("A", "B", "New", "C");
        }

        @Test
        void amongEntriesDraggedOutOfOrder_itGoesBeforeTheFirstItBeats() {
            InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.AS_PLACED);
            // the GM dragged C, the lowest, above B
            List<CombatEntry> list = new ArrayList<>(List.of(entry("A", 18), entry("C", 5), entry("B", 12)));
            order(rules).place(list, entry("New", 10));
            assertThat(names(list)).containsExactly("A", "New", "C", "B");
        }

        @Test
        void anEntryPlacedAgainMovesFromWhereItWas() {
            InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.AS_PLACED);
            CombatEntry moved = entry("Moved", 3);
            List<CombatEntry> list = new ArrayList<>(List.of(entry("A", 18), moved, entry("B", 12)));
            moved.setValue(20);
            order(rules).place(list, moved);
            assertThat(names(list)).containsExactly("Moved", "A", "B");
        }

        @Test
        void anEntryThatBeatsNoneGoesBeforeThoseWithoutAValue() {
            InitiativeRules rules = rules(Order.HIGHEST_FIRST, LastTie.AS_PLACED);
            List<CombatEntry> list = new ArrayList<>(List.of(entry("A", 18), entry("Waiting", null)));
            order(rules).place(list, entry("New", 1));
            assertThat(names(list)).containsExactly("A", "New", "Waiting");
        }
    }
}
