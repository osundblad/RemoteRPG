package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A list saved whole: entries with an id change the stored ones, the others are new, and those left out go. */
class OrderedListsTests {

    /** A stored entry, and one of the list as the GM sends it. */
    private static final class Stored {
        final UUID id = UUID.randomUUID();
        String name;
        int order;

        Stored(String name, int order) {
            this.name = name;
            this.order = order;
        }
    }

    private record Entry(UUID id, String name) {
    }

    private static OrderedLists.Merged<Stored> merge(List<Entry> list, List<Stored> stored) {
        return OrderedLists.merge(list, stored, Entry::id, s -> s.id, (e, i) -> new Stored(e.name(), i),
                (e, s, i) -> {
                    s.name = e.name();
                    s.order = i;
                }, "Unknown thing");
    }

    @Test
    void changesTheStoredOnesInTheListsOrder_makesTheNewOnes_andSaysWhichGo() {
        Stored a = new Stored("a", 0);
        Stored b = new Stored("b", 1);
        Stored c = new Stored("c", 2);

        OrderedLists.Merged<Stored> merged = merge(List.of(new Entry(c.id, "C"), new Entry(null, "new"),
                new Entry(a.id, "a")), List.of(a, b, c));

        assertThat(merged.saved()).extracting(s -> s.name).containsExactly("C", "new", "a");
        assertThat(merged.saved()).extracting(s -> s.order).containsExactly(0, 1, 2);
        assertThat(merged.saved().getFirst()).isSameAs(c);
        assertThat(merged.removed()).containsExactly(b.id);
    }

    @Test
    void anIdTheCampaignHasNot_orOneGivenTwice_isRefused() {
        Stored a = new Stored("a", 0);

        assertThatThrownBy(() -> merge(List.of(new Entry(UUID.randomUUID(), "x")), List.of(a)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unknown thing");
        assertThatThrownBy(() -> merge(List.of(new Entry(a.id, "a"), new Entry(a.id, "again")), List.of(a)))
                .hasMessageContaining("Unknown thing");
    }

    @Test
    void aNameIsThereOfAtMostItsLengthAndOnce_ignoringCase() {
        Set<String> seen = new HashSet<>();

        assertThat(ListNoun.STAT.checked("  Strength ", 20, seen)).isEqualTo("Strength");
        assertThatThrownBy(() -> ListNoun.STAT.checked(" ", 20, seen)).hasMessageContaining("Every stat needs a name");
        assertThatThrownBy(() -> ListNoun.GEAR.checked("x".repeat(21), 20, seen))
                .hasMessageContaining("Gear names can be at most 20 characters");
        assertThatThrownBy(() -> ListNoun.STAT.checked("STRENGTH", 20, seen))
                .hasMessageContaining("There are two stats called STRENGTH");
        assertThat(ListNoun.SKILL.checked("Strength", 20, null)).as("not counted").isEqualTo("Strength");
        assertThat(new ArrayList<>(seen)).containsExactly("strength");
    }
}
