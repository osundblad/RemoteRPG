package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;

import java.util.Comparator;
import java.util.List;
import java.util.function.Predicate;

/**
 * The order of a fight's entries by the campaign's initiative rules: by value, highest or lowest first; then by each
 * tie-breaker, a higher result first (in every game that has them, also those where the lowest value goes first); then
 * an entry of PCs/NPCs before a free entry; then as the rules' last tie says. Entries without a value come after those
 * with one. What is still equal stays as it was placed, so a GM who drags tied entries keeps their order.
 */
final class CombatOrder implements Comparator<CombatEntry> {

    private final InitiativeRules rules;
    /** Whether an entry has a PC in it, for "PCs first" and "NPCs first". */
    private final Predicate<CombatEntry> hasPc;

    CombatOrder(InitiativeRules rules, Predicate<CombatEntry> hasPc) {
        this.rules = rules;
        this.hasPc = hasPc;
    }

    @Override
    public int compare(CombatEntry a, CombatEntry b) {
        if (a.getValue() == null || b.getValue() == null) {
            return Boolean.compare(a.getValue() == null, b.getValue() == null);
        }
        int byValue = Integer.compare(a.getValue(), b.getValue());
        if (byValue != 0) {
            return rules.order() == InitiativeRules.Order.HIGHEST_FIRST ? -byValue : byValue;
        }
        for (int i = 0; i < rules.ties().size(); i++) {
            Double x = tie(a, i);
            Double y = tie(b, i);
            if (x == null || y == null) {
                if (x != null || y != null) {
                    return x == null ? 1 : -1;
                }
                continue;
            }
            int byTie = Double.compare(y, x);
            if (byTie != 0) {
                return byTie;
            }
        }
        int free = Boolean.compare(a.isFree(), b.isFree());
        if (free != 0) {
            return free;
        }
        return switch (rules.lastTie()) {
            case AS_PLACED -> 0;
            case PCS_FIRST -> Boolean.compare(!hasPc.test(a), !hasPc.test(b));
            case NPCS_FIRST -> Boolean.compare(hasPc.test(a), hasPc.test(b));
            case ROLL_AGAIN -> Integer.compare(b.getTieRoll(), a.getTieRoll());
        };
    }

    private static @Nullable Double tie(CombatEntry entry, int index) {
        return index < entry.getTies().size() ? entry.getTies().get(index) : null;
    }

    /** Sorts the entries; those that are equal keep the order they had. */
    void sort(List<CombatEntry> entries) {
        entries.sort(this);
    }

    /**
     * Puts an entry in its place among the others, which may have been dragged out of order: just before the first one
     * it goes before, else at the end. It comes after the entries it ties with.
     */
    void place(List<CombatEntry> entries, CombatEntry entry) {
        entries.remove(entry);
        for (int i = 0; i < entries.size(); i++) {
            if (compare(entry, entries.get(i)) < 0) {
                entries.add(i, entry);
                return;
            }
        }
        entries.add(entry);
    }
}
