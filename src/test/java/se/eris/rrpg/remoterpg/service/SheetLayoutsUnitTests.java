package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.SheetLayoutStore.Layouts;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static se.eris.rrpg.remoterpg.dto.SheetLayoutNode.part;

/** The in-memory store of layouts, renaming skill groups in them, and the layouts of the GM's other campaigns. */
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

    /** The full sheet's layout, the panel following it. */
    private static Layouts full(SheetLayoutNode layout) {
        return new Layouts(layout, null);
    }

    @Test
    void theStoreKeepsTheLayoutsOfEachCampaign_andNoneForTheDefault() {
        Layouts saved = new Layouts(column("c", part("s", "stats")), column("p", part("h", "hp")));
        assertThat(store.find(sessionId)).isEmpty();

        store.save(sessionId, saved);
        assertThat(store.find(sessionId)).contains(saved);
        assertThat(store.find(UUID.randomUUID())).isEmpty();

        store.save(sessionId, Layouts.NONE);
        assertThat(store.find(sessionId)).isEmpty();
        store.save(sessionId, saved);
        store.remove(sessionId);
        assertThat(store.find(sessionId)).isEmpty();
    }

    @Test
    void groupsRenamedAtOnceSwapTheirParts_inBothLayouts_keepingWhatElseTheyHave() {
        SheetLayoutNode text = SheetLayoutNode.builder().id("t").kind("text").text("Skills").build();
        store.save(sessionId, new Layouts(column("c", row("r", part("a", "skills:A").toBuilder().columns(2).build(),
                part("b", "skills:B")).toBuilder().title("Both").build(), text), column("p", part("pa", "skills:A"))));

        layouts.renameGroups(sessionId, Map.of("A", "B", "B", "A"));

        assertThat(store.find(sessionId)).contains(new Layouts(column("c", row("r",
                part("a", "skills:B").toBuilder().columns(2).build(), part("b", "skills:A"))
                .toBuilder().title("Both").build(), text), column("p", part("pa", "skills:B"))));
    }

    @Test
    void aGroupRenamedToAnotherPlacedOnesNameLeavesOnePart_andNoEmptyBox() {
        store.save(sessionId, full(column("c", row("r", part("a", "skills:A")), part("b", "skills:B"))));

        layouts.renameGroups(sessionId, Map.of("B", "A"));

        assertThat(store.find(sessionId)).contains(full(column("c", row("r", part("a", "skills:A")))));
    }

    @Test
    void withoutALayoutOrAPlacedGroupNothingChanges() {
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
        store.save(sessionId, full(column("c", part("s", "stats"))));
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
    }

    private static SessionInfo campaign(UUID sessionId, String name, Role role) {
        return new SessionInfo(sessionId, name, null, UUID.randomUUID(), "Morgan", role, null, false, false);
    }

    @Test
    void theGmCopiesFromTheOtherCampaignsTheyAreAGmOf_thatHaveLayouts() {
        UUID mine = UUID.randomUUID();
        UUID played = UUID.randomUUID();
        UUID plain = UUID.randomUUID();
        SheetLayoutNode layout = column("c", part("s", "stats"));
        SheetLayoutNode panel = column("p", part("h", "hp"));
        store.save(mine, new Layouts(layout, panel));
        store.save(played, full(column("p", part("w", "weapons"))));
        store.save(sessionId, full(column("here", part("h", "hp"))));
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);

        List<SheetLayouts.Source> others = layouts.others(gm, sessionId, List.of(
                campaign(mine, "Tomb", Role.GM), campaign(played, "Their game", Role.PLAYER),
                campaign(plain, "Plain", Role.GM), campaign(sessionId, "This one", Role.GM)));

        assertThat(others).containsExactly(new SheetLayouts.Source(mine, "Tomb", layout, panel));
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);
        assertThatThrownBy(() -> layouts.others(player, sessionId, List.of()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }
}
