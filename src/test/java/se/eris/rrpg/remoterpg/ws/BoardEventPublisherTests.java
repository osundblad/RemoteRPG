package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.DiscordChanged;
import se.eris.rrpg.remoterpg.service.DiscordEvents;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.RulesUpdate;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Events of several campaigns at once go each to its own campaign; a sheet only to those who may see it; a change of
 * the rules before what follows from it.
 */
class BoardEventPublisherTests {

    private final SimpMessagingTemplate template = mock(SimpMessagingTemplate.class);
    private final PlayerFilter filter = mock(PlayerFilter.class);
    private final DiscordEvents discord = mock(DiscordEvents.class);
    private final BoardEventPublisher publisher = new BoardEventPublisher(template, filter, mock(FogService.class),
            mock(DragSnapshots.class), discord);

    @Test
    void eachEventIsSeenByTheDiscordChannels() {
        UUID campaign = UUID.randomUUID();
        BoardEvent renamed = BoardEvent.sessionRenamed("Keep");

        publisher.publish(campaign, renamed);

        verify(discord).seen(campaign, renamed);
    }

    @Test
    void aChangedDiscordChannelIsToldOnlyTheGms() {
        UUID campaign = UUID.randomUUID();

        publisher.onDiscordChanged(new DiscordChanged(campaign));

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), BoardEvent.discordChanged());
        verifyNoMoreInteractions(template);
        verifyNoInteractions(filter);
    }

    @Test
    void eachEventGoesToItsOwnCampaign() {
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        BoardEvent renamedHere = BoardEvent.gmViewRequest();
        BoardEvent renamedThere = BoardEvent.gmViewRequest();
        when(filter.forPlayers(renamedHere)).thenReturn(renamedHere);
        when(filter.forPlayers(renamedThere)).thenReturn(renamedThere);

        List.of(new CampaignEvent(first, renamedHere), new CampaignEvent(second, renamedThere))
                .forEach(publisher::publish);

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(first), renamedHere);
        verify(template).convertAndSend(BoardEventPublisher.playersTopic(first), renamedHere);
        verify(template).convertAndSend(BoardEventPublisher.gmTopic(second), renamedThere);
        verify(template).convertAndSend(BoardEventPublisher.playersTopic(second), renamedThere);
    }

    /**
     * A handout goes whole to the GM, and to each player it concerns only on their own queue: what they may read of
     * it, or its removal. The players' filter keeps it off the players' topic.
     */
    @Test
    void aHandoutGoesWholeToTheGm_andToEachPlayerItConcernsOnlyOnTheirOwnQueue() {
        UUID campaign = UUID.randomUUID();
        UUID alice = UUID.randomUUID();
        UUID bob = UUID.randomUUID();
        BoardEvent forAlice = BoardEvent.handoutUpdated(mock(HandoutDto.class), null);
        BoardEvent goneForBob = BoardEvent.handoutRemoved(UUID.randomUUID(), null);
        BoardEvent handout = BoardEvent.handoutUpdated(mock(HandoutDto.class),
                List.of(new BoardEvent.Private(alice, forAlice), new BoardEvent.Private(bob, goneForBob)));
        when(filter.forPlayers(handout)).thenReturn(null);

        publisher.publish(campaign, handout);

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), handout);
        verify(template).convertAndSendToUser(alice.toString(), "/queue/handout", forAlice);
        verify(template).convertAndSendToUser(bob.toString(), "/queue/handout", goneForBob);
        verifyNoMoreInteractions(template);
    }

    /**
     * The whole sheet goes to the GM, the one without the held experience to each player controlling the PC on their
     * own queue, and only the token updates (its wounds) to everybody: here the players' filter lets everything
     * through, so a sheet sent on the players' topic would show.
     */
    @Test
    void aSheetGoesWholeToTheGm_withoutHeldExperienceToItsOwners_andOnlyItsTokensToThePlayersTopic() {
        UUID campaign = UUID.randomUUID();
        UUID alice = UUID.randomUUID();
        UUID bob = UUID.randomUUID();
        BoardEvent sheet = BoardEvent.sheetChanged(mock(CharacterSheetDto.class));
        BoardEvent playerSheet = BoardEvent.sheetChanged(mock(CharacterSheetDto.class));
        BoardEvent wounds = BoardEvent.tokenUpdated(UUID.randomUUID(), mock(TokenDto.class));
        when(filter.forPlayers(any())).thenAnswer(invocation -> invocation.getArgument(0));

        publisher.publishSheet(new CharacterSheets.Change(campaign, sheet, playerSheet, Set.of(alice, bob),
                List.of(wounds)));

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), sheet);
        verify(template).convertAndSendToUser(alice.toString(), "/queue/sheet", playerSheet);
        verify(template).convertAndSendToUser(bob.toString(), "/queue/sheet", playerSheet);
        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), wounds);
        verify(template).convertAndSend(BoardEventPublisher.playersTopic(campaign), wounds);
        verifyNoMoreInteractions(template);
    }

    /** The rules, then the layout, so a client has both before the sheets that use them; the wounds last. */
    @Test
    void aChangeOfTheRulesGoesOutBeforeTheLayout_theSheetsAndTheWounds() {
        UUID campaign = UUID.randomUUID();
        BoardEvent rules = BoardEvent.skillsChanged(List.of(), true);
        BoardEvent layout = BoardEvent.sheetLayoutChanged(null, null);
        BoardEvent sheet = BoardEvent.sheetChanged(mock(CharacterSheetDto.class));
        BoardEvent wounds = BoardEvent.tokenUpdated(UUID.randomUUID(), mock(TokenDto.class));

        publisher.publishRules(campaign, new RulesUpdate(rules, layout,
                List.of(new CharacterSheets.Change(campaign, sheet, sheet, Set.of(), List.of())), List.of(wounds)));

        InOrder order = inOrder(template);
        order.verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), rules);
        order.verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), layout);
        order.verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), sheet);
        order.verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), wounds);
        verifyNoMoreInteractions(template); // the players' filter lets nothing through here
    }

    @Test
    void aChangeOfTheRulesWithoutALayoutSendsNone() {
        UUID campaign = UUID.randomUUID();
        BoardEvent rules = BoardEvent.skillsChanged(List.of(), false);

        publisher.publishRules(campaign, RulesUpdate.withWounds(rules, List.of(), List.of()));

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), rules);
        verifyNoMoreInteractions(template);
    }
}
