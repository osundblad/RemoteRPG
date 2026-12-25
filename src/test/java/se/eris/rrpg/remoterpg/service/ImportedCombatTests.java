package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** What of an archive's fight is imported ({@link MapArchive#importedCombat}). */
class ImportedCombatTests {

    private final UUID orc = UUID.randomUUID();
    private final UUID elf = UUID.randomUUID();
    private final Map<UUID, UUID> tokenIds = Map.of(orc, UUID.randomUUID(), elf, UUID.randomUUID());
    private final Combat archived = new Combat();

    private CombatEntry entry(UUID token) {
        CombatEntry entry = new CombatEntry(List.of(token), null);
        archived.getEntries().add(entry);
        return entry;
    }

    private void extraTurns(CombatEntry of, int count) {
        for (int i = 0; i < count; i++) {
            CombatEntry extra = new CombatEntry(of.getTokens(), null);
            extra.setExtraOf(of.getId());
            archived.getEntries().add(extra);
        }
    }

    private long turns(Combat combat, UUID token) {
        return combat.getEntries().stream().filter(e -> e.getTokens().contains(tokenIds.get(token))).count();
    }

    @Test
    void eachEntryHasAsManyTurnsAsTheRulesAllow() {
        CombatEntry orcs = entry(orc);
        CombatEntry elves = entry(elf);
        extraTurns(orcs, 50);
        extraTurns(elves, InitiativeRules.MAX_TURNS - 1);

        Combat combat = MapArchive.importedCombat(archived, tokenIds, new HashMap<>());

        assertThat(turns(combat, orc)).isEqualTo(InitiativeRules.MAX_TURNS);
        assertThat(turns(combat, elf)).isEqualTo(InitiativeRules.MAX_TURNS);
        assertThat(combat.getEntries()).filteredOn(CombatEntry::isExtra).extracting(CombatEntry::getExtraOf)
                .containsOnly(combat.getEntries().get(0).getId(), combat.getEntries().get(1).getId());
    }

    @Test
    void whenTheTurnItIsIsLeftOut_theRoundIsOver() {
        CombatEntry orcs = entry(orc);
        extraTurns(orcs, InitiativeRules.MAX_TURNS);
        archived.setStage(Combat.Stage.RUNNING);
        archived.setCurrent(archived.getEntries().getLast().getId());

        Combat combat = MapArchive.importedCombat(archived, tokenIds, new HashMap<>());

        assertThat(combat.getStage()).isEqualTo(Combat.Stage.ROUND_OVER);
        assertThat(combat.getCurrent()).isNull();
    }

    private List<CombatEntry> imported() {
        return MapArchive.importedCombat(archived, tokenIds, new HashMap<>()).getEntries();
    }

    @Test
    void aProblemIsKeptAsRollingWouldHaveMadeIt_andAFreeEntryHasNone() {
        char control = 1;
        entry(orc).setProblem(control + "No " + control + "DEX");
        entry(elf).setProblem("x".repeat(500));
        CombatEntry free = new CombatEntry(List.of(), "The ceiling falls");
        free.setProblem("Typed");
        archived.getEntries().add(free);

        List<CombatEntry> entries = imported();

        assertThat(entries).extracting(CombatEntry::getProblem).startsWith("No DEX").endsWith((String) null)
                .hasSize(3);
        assertThat(entries.get(1).getProblem()).hasSize(InitiativeRolls.MAX_PROBLEM);
    }

    @Test
    void aProblemWithNothingToShowIsNone() {
        entry(orc).setProblem(String.valueOf((char) 1));

        assertThat(imported().getFirst().getProblem()).isNull();
    }

    @ParameterizedTest
    @ValueSource(ints = {InitiativeRolls.MAX_VALUE + 1, -InitiativeRolls.MAX_VALUE - 1, Integer.MIN_VALUE})
    void aValueFurtherFromZeroThanOneTypedIsRefused(int value) {
        entry(orc).setValue(value);

        refused(this::imported, HttpStatus.BAD_REQUEST, "A fight's value is from -9999 to 9999");
    }
}
