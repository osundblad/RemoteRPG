package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static se.eris.rrpg.remoterpg.dto.SheetLayoutNode.block;
import static se.eris.rrpg.remoterpg.dto.SheetLayoutNode.group;

/** The in-memory store of layouts, and renaming skill groups in a layout. */
class SheetLayoutsUnitTests {

    private final InMemorySheetLayoutStore store = new InMemorySheetLayoutStore();
    private final SheetLayouts layouts = new SheetLayouts(store,
            mock(se.eris.rrpg.remoterpg.repository.CampaignSkillRepository.class),
            mock(se.eris.rrpg.remoterpg.repository.CampaignStatRepository.class));
    private final UUID sessionId = UUID.randomUUID();

    private static SheetLayoutNode column(SheetLayoutNode... children) {
        return group(SheetLayoutNode.COLUMN, null, List.of(children));
    }

    private static SheetLayoutNode row(SheetLayoutNode... children) {
        return group(SheetLayoutNode.ROW, null, List.of(children));
    }

    @Test
    void theStoreKeepsOneLayoutPerCampaign() {
        SheetLayoutNode layout = column(block("stats", null, null));
        assertThat(store.find(sessionId)).isEmpty();

        store.save(sessionId, layout);
        assertThat(store.find(sessionId)).contains(layout);
        assertThat(store.find(UUID.randomUUID())).isEmpty();

        store.remove(sessionId);
        assertThat(store.find(sessionId)).isEmpty();
    }

    @Test
    void groupsRenamedAtOnceSwapTheirBlocks() {
        store.save(sessionId, column(row(block("skills:A", 2, null), block("skills:B", null, null)),
                block("stats", null, null, List.of("POW"))));

        layouts.renameGroups(sessionId, Map.of("A", "B", "B", "A"));

        assertThat(store.find(sessionId)).contains(
                column(row(block("skills:B", 2, null), block("skills:A", null, null)),
                        block("stats", null, null, List.of("POW"))));
    }

    @Test
    void aGroupRenamedToAnotherPlacedOnesNameLeavesOneBlock_andNoEmptyRow() {
        store.save(sessionId, column(row(block("skills:A", null, null)), block("skills:B", 3, null)));

        layouts.renameGroups(sessionId, Map.of("B", "A"));

        assertThat(store.find(sessionId)).contains(column(row(block("skills:A", null, null))));
    }

    @Test
    void withoutALayoutOrAPlacedGroupNothingChanges() {
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
        store.save(sessionId, column(block("stats", null, null)));
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
    }
}
