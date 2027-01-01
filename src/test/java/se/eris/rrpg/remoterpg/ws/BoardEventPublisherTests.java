package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.dto.OwnerOffer;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.CombatTracker;
import se.eris.rrpg.remoterpg.service.DiscordChanged;
import se.eris.rrpg.remoterpg.service.SavingChanged;
import se.eris.rrpg.remoterpg.service.DiscordEvents;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.PlayersFightBehind;
import se.eris.rrpg.remoterpg.service.PlayersFights;
import se.eris.rrpg.remoterpg.service.ShownDrags;
import se.eris.rrpg.remoterpg.service.RulesUpdate;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.LinkedHashSet;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.messaging.simp.user.SimpUser;
import org.springframework.messaging.simp.user.SimpSession;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import java.util.Set;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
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
    private final SimpUserRegistry users = mock(SimpUserRegistry.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final BoardEventPublisher publisher = new BoardEventPublisher(template, filter, mock(FogService.class),
            mock(DragSnapshots.class), discord, users, mock(PlayersFights.class),
            new ShownDrags(), sockets);

    /** The participant has these connections open (tabs), as Spring's registry of users knows them. */
    private void connected(UUID participantId, String... connectionIds) {
        SimpUser user = mock(SimpUser.class);
        Set<SimpSession> sessions = new LinkedHashSet<>();
        for (String id : connectionIds) {
            SimpSession session = mock(SimpSession.class);
            when(session.getId()).thenReturn(id);
            sessions.add(session);
        }
        when(user.getSessions()).thenReturn(sessions);
        when(users.getUser(participantId.toString())).thenReturn(user);
    }

    /**
     * That the payload was sent to the queue on that connection alone: by its id, not the participant's, by which
     * Spring would send it to their other connections when this one has just closed.
     */
    private void sentOn(String connectionId, String queue, Object payload) {
        verify(template).convertAndSendToUser(eq(connectionId), eq(queue), eq(payload),
                argThat((Map<String, Object> headers) -> connectionId.equals(headers.get(
                        SimpMessageHeaderAccessor.SESSION_ID_HEADER))));
    }

    private static RollDto hiddenRollOf(UUID participantId) {
        RollDto roll = mock(RollDto.class);
        when(roll.participantId()).thenReturn(participantId);
        when(roll.hidden()).thenReturn(true);
        return roll;
    }

    /** What goes to a player privately goes to each of their connections on its own; nowhere when they have none. */
    @Test
    void aPrivateMessageGoesToEachConnectionOfThePlayer_oneAtATime() {
        UUID campaign = UUID.randomUUID();
        UUID alice = UUID.randomUUID();
        UUID bob = UUID.randomUUID();
        connected(alice, "tab-1", "tab-2");
        BoardEvent roll = BoardEvent.rolled(hiddenRollOf(alice));
        BoardEvent bobsRoll = BoardEvent.rolled(hiddenRollOf(bob));

        publisher.publishRoll(campaign, roll);
        publisher.publishRoll(campaign, bobsRoll);

        sentOn("tab-1", "/queue/roll", roll);
        sentOn("tab-2", "/queue/roll", roll);
        verify(template, never()).convertAndSendToUser(any(), any(), eq(bobsRoll), anyMap());
    }

    /**
     * Not on the GMs' topic: whom the campaign is offered to is no business of the other GMs. Nor on a connection in
     * the place of one of the two where they are not signed in as themselves, as a superadmin's visit.
     */
    @Test
    void anOfferOfTheCampaignGoesOnlyToTheTwoItConcerns_whereTheyAreSignedInAsThemselves() {
        UUID owner = UUID.randomUUID();
        UUID ownerUser = UUID.randomUUID();
        UUID alice = UUID.randomUUID();
        UUID aliceUser = UUID.randomUUID();
        connected(owner, "tab-1");
        connected(alice, "tab-2", "a visit");
        when(sockets.runningAs(owner, ownerUser)).thenReturn(Set.of("tab-1"));
        when(sockets.runningAs(alice, aliceUser)).thenReturn(Set.of("tab-2"));
        BoardEvent.Private toOwner = BoardEvent.ownerOfferTo(owner, ownerUser, new OwnerOffer(alice, false));
        BoardEvent.Private toAlice = BoardEvent.ownerOfferTo(alice, aliceUser, new OwnerOffer(alice, true));

        publisher.publish(UUID.randomUUID(), BoardEvent.ownerOffer(List.of(toOwner, toAlice)));

        sentOn("tab-1", "/queue/handout", toOwner.event());
        sentOn("tab-2", "/queue/handout", toAlice.event());
        verifyNoMoreInteractions(template);
    }

    @Test
    void theNpcsHiddenRollsGoToTheGmsAlone_whoeverStartedTheRound() {
        UUID campaign = UUID.randomUUID();
        UUID alice = UUID.randomUUID();
        connected(alice, "tab-1");
        BoardEvent roll = BoardEvent.rolled(new RollDto(UUID.randomUUID(), alice, "Alice", "d20", List.of(), true,
                Instant.now(), List.of(new RollDto.PcRoll(UUID.randomUUID(), "Orc", List.of())), false, "Initiative"));

        publisher.publishRoll(campaign, roll);

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), roll);
        verifyNoMoreInteractions(template);
    }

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
    void whetherTheCampaignIsSavedIsToldOnlyTheGms() {
        UUID campaign = UUID.randomUUID();
        Instant since = Instant.parse("2026-12-25T17:42:00Z");

        publisher.onSavingChanged(new SavingChanged(campaign, since));
        publisher.onSavingChanged(new SavingChanged(campaign, null));

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), BoardEvent.savingChanged(since));
        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), BoardEvent.savingChanged(null));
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
        connected(alice, "a-1");
        connected(bob, "b-1");

        publisher.publish(campaign, handout);

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), handout);
        sentOn("a-1", "/queue/handout", forAlice);
        sentOn("b-1", "/queue/handout", goneForBob);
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
        connected(alice, "a-1");
        connected(bob, "b-1");

        publisher.publishSheet(new CharacterSheets.Change(campaign, sheet, playerSheet, Set.of(alice, bob),
                List.of(wounds)));

        verify(template).convertAndSend(BoardEventPublisher.gmTopic(campaign), sheet);
        sentOn("a-1", "/queue/sheet", playerSheet);
        sentOn("b-1", "/queue/sheet", playerSheet);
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

    @Test
    void aBoardLoadedWithAnOlderFightHasThePlayersSentTheFightNow_whenItIsNotWhatTheyHave() {
        UUID campaign = UUID.randomUUID();
        UUID map = UUID.randomUUID();
        CombatDto now = new CombatDto(Combat.Stage.RUNNING, null, List.of(), null, false);
        CombatTracker combats = mock(CombatTracker.class);
        when(combats.playersFight(map)).thenReturn(Optional.of(now));
        PlayersFights fights = new PlayersFights(combats, mock(ApplicationEventPublisher.class));
        BoardEventPublisher publisher = new BoardEventPublisher(template, filter, mock(FogService.class),
                mock(DragSnapshots.class), discord, users, fights, new ShownDrags(), sockets);

        publisher.onPlayersFightBehind(new PlayersFightBehind(campaign, map));
        publisher.onPlayersFightBehind(new PlayersFightBehind(campaign, map));

        verify(template).convertAndSend(BoardEventPublisher.playersTopic(campaign), BoardEvent.combatUpdated(map, now));
        verifyNoMoreInteractions(template);
    }

    /** The sender alone is told of a command that was dropped as the database was away, as of one that failed so. */
    @Test
    void whoSentACommandThatCouldNotBeCheckedIsTold() {
        publisher.onNotChecked(new CampaignOrderInterceptor.NotChecked("tab-1",
                new IllegalStateException("no answer")));

        sentOn("tab-1", "/queue/errors", new ErrorMessage(500, BoardMessageController.SERVER_FAULT));
    }
}
