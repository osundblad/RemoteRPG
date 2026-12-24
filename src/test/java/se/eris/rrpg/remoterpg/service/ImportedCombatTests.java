package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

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
}
