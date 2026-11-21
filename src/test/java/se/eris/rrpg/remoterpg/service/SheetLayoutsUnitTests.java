package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static se.eris.rrpg.remoterpg.dto.SheetLayoutNode.part;

/** The in-memory store of layouts, and renaming skill groups in a layout. */
class SheetLayoutsUnitTests {

    private final InMemorySheetLayoutStore store = new InMemorySheetLayoutStore();
    private final SheetLayouts layouts = new SheetLayouts(store,
            mock(se.eris.rrpg.remoterpg.repository.CampaignSkillRepository.class),
            mock(se.eris.rrpg.remoterpg.repository.CampaignStatRepository.class));
    private final UUID sessionId = UUID.randomUUID();

    private static SheetLayoutNode column(String id, SheetLayoutNode... children) {
        return SheetLayoutNode.box(id, SheetLayoutNode.COLUMN, List.of(children));
    }

    private static SheetLayoutNode row(String id, SheetLayoutNode... children) {
        return SheetLayoutNode.box(id, SheetLayoutNode.ROW, List.of(children));
    }

    @Test
    void theStoreKeepsOneLayoutPerCampaign() {
        SheetLayoutNode layout = column("c", part("s", "stats"));
        assertThat(store.find(sessionId)).isEmpty();

        store.save(sessionId, layout);
        assertThat(store.find(sessionId)).contains(layout);
        assertThat(store.find(UUID.randomUUID())).isEmpty();

        store.remove(sessionId);
        assertThat(store.find(sessionId)).isEmpty();
    }

    @Test
    void groupsRenamedAtOnceSwapTheirParts_keepingWhatElseTheyHave() {
        SheetLayoutNode text = SheetLayoutNode.builder().id("t").kind("text").text("Skills").build();
        store.save(sessionId, column("c", row("r", part("a", "skills:A").toBuilder().columns(2).build(),
                part("b", "skills:B")).toBuilder().title("Both").build(), text));

        layouts.renameGroups(sessionId, Map.of("A", "B", "B", "A"));

        assertThat(store.find(sessionId)).contains(column("c", row("r",
                part("a", "skills:B").toBuilder().columns(2).build(), part("b", "skills:A"))
                .toBuilder().title("Both").build(), text));
    }

    @Test
    void aGroupRenamedToAnotherPlacedOnesNameLeavesOnePart_andNoEmptyBox() {
        store.save(sessionId, column("c", row("r", part("a", "skills:A")), part("b", "skills:B")));

        layouts.renameGroups(sessionId, Map.of("B", "A"));

        assertThat(store.find(sessionId)).contains(column("c", row("r", part("a", "skills:A"))));
    }

    @Test
    void withoutALayoutOrAPlacedGroupNothingChanges() {
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
        store.save(sessionId, column("c", part("s", "stats")));
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
    }
}
