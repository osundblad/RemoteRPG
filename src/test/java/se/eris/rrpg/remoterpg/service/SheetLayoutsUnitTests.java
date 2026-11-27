package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SheetLayoutNode;
import se.eris.rrpg.remoterpg.repository.CampaignSkillRepository;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.SheetLayouts.Layouts;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.dto.SheetLayoutNode.part;

/** The layouts kept with a campaign, renaming skill groups in them, and the layouts of the GM's other campaigns. */
class SheetLayoutsUnitTests {

    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final SheetLayouts layouts = new SheetLayouts(sessions, mock(CampaignSkillRepository.class),
            mock(CampaignStatRepository.class));
    private final GameSession campaign = new GameSession("Here", "HERE");
    private final UUID sessionId = campaign.getId();

    {
        when(sessions.findById(sessionId)).thenReturn(Optional.of(campaign));
    }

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

    /** Sets the layouts in the campaign's columns. */
    private static void keep(GameSession campaign, Layouts kept) {
        campaign.setSheetLayout(kept.full());
        campaign.setSheetPanelLayout(kept.panel());
    }

    @Test
    void theLayoutsAreTheCampaignsColumns_andNoneForACampaignThereIsNoneOf() {
        Layouts kept = new Layouts(column("c", part("s", "stats")), column("p", part("h", "hp")));
        assertThat(layouts.get(sessionId)).isEqualTo(Layouts.NONE);

        keep(campaign, kept);

        assertThat(layouts.get(sessionId)).isEqualTo(kept);
        assertThat(layouts.get(UUID.randomUUID())).isEqualTo(Layouts.NONE);
    }

    @Test
    void groupsRenamedAtOnceSwapTheirParts_inBothLayouts_keepingWhatElseTheyHave() {
        SheetLayoutNode text = SheetLayoutNode.builder().id("t").kind("text").text("Skills").build();
        keep(campaign, new Layouts(column("c", row("r", part("a", "skills:A").toBuilder().columns(2).build(),
                part("b", "skills:B")).toBuilder().title("Both").build(), text), column("p", part("pa", "skills:A"))));

        layouts.renameGroups(sessionId, Map.of("A", "B", "B", "A"));

        assertThat(layouts.get(sessionId)).isEqualTo(new Layouts(column("c", row("r",
                part("a", "skills:B").toBuilder().columns(2).build(), part("b", "skills:A"))
                .toBuilder().title("Both").build(), text), column("p", part("pa", "skills:B"))));
    }

    @Test
    void aGroupRenamedToAnotherPlacedOnesNameLeavesOnePart_andNoEmptyBox() {
        keep(campaign, full(column("c", row("r", part("a", "skills:A")), part("b", "skills:B"))));

        layouts.renameGroups(sessionId, Map.of("B", "A"));

        assertThat(layouts.get(sessionId)).isEqualTo(full(column("c", row("r", part("a", "skills:A")))));
    }

    @Test
    void withoutALayoutOrAPlacedGroupNothingChanges() {
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
        keep(campaign, full(column("c", part("s", "stats"))));
        assertThat(layouts.renameGroups(sessionId, Map.of("A", "B"))).isNull();
    }

    private static SessionInfo campaign(UUID sessionId, String name, Role role) {
        return new SessionInfo(sessionId, name, null, UUID.randomUUID(), "Morgan", role, null, false, false);
    }

    /** The other campaigns are read as committed, all at once, rather than one by one into memory. */
    @Test
    void theGmCopiesFromTheOtherCampaignsTheyAreAGmOf_thatHaveLayouts() {
        GameSession mine = new GameSession("Tomb", "TOMB");
        GameSession plain = new GameSession("Plain", "PLAIN");
        UUID played = UUID.randomUUID();
        SheetLayoutNode layout = column("c", part("s", "stats"));
        SheetLayoutNode panel = column("p", part("h", "hp"));
        keep(mine, new Layouts(layout, panel));
        keep(campaign, full(column("here", part("h", "hp"))));
        when(sessions.findCommitted(List.of(mine.getId(), plain.getId())))
                .thenReturn(Map.of(mine.getId(), mine, plain.getId(), plain));
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);

        List<SheetLayouts.Source> others = layouts.others(gm, sessionId, List.of(
                campaign(mine.getId(), "Tomb", Role.GM), campaign(played, "Their game", Role.PLAYER),
                campaign(plain.getId(), "Plain", Role.GM), campaign(sessionId, "This one", Role.GM)));

        assertThat(others).containsExactly(new SheetLayouts.Source(mine.getId(), "Tomb", layout, panel));
        verify(sessions, never()).findById(any());
        ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);
        assertThatThrownBy(() -> layouts.others(player, sessionId, List.of()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }
}
