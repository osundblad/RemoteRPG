package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.simp.user.UserDestinationMessageHandler;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.WebSocketSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.Principal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A command for a campaign is let through only from a login in that campaign, whatever its handler checks; a
 * subscription only to the campaign's own topics that the login may hear, once for each connection.
 */
class InboundGuardTests {

    private final ConnectionCheck check = mock(ConnectionCheck.class);
    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final InboundGuard guard = new InboundGuard(check, sockets);
    private final UUID campaign = UUID.randomUUID();
    private final ParticipantPrincipal player = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.PLAYER);

    private static Message<byte[]> send(String destination, Principal user) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
        accessor.setDestination(destination);
        accessor.setUser(user);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    private static Principal login(ParticipantPrincipal participant) {
        return UsernamePasswordAuthenticationToken.authenticated(participant, null, List.of());
    }

    @Test
    void aCommandForTheSendersOwnCampaignGoesThrough() {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        Message<byte[]> roll = send("/app/session/" + campaign + "/roll", login(player));

        assertThat(guard.preSend(roll, null)).isSameAs(roll);
    }

    /**
     * A command from a connection whose login has ended (its user blocked since it was made) is dropped, and that
     * connection alone is closed: the participant's newer ones stay; one whose participant is gone closes them all.
     */
    @Test
    void aCommandFromAnEndedLoginIsDropped_andOnlyItsConnectionClosed() {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.ENDED);
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
        accessor.setDestination("/app/session/" + campaign + "/roll");
        accessor.setUser(login(player));
        accessor.setSessionId("connection-1");
        Message<byte[]> roll = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());

        assertThat(guard.preSend(roll, null)).as("dropped").isNull();
        verify(sockets).closeConnection(player.participantId(), "connection-1");
        verify(sockets, never()).close(any());

        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.GONE);
        assertThat(guard.preSend(roll, null)).as("dropped").isNull();
        verify(sockets).close(player.participantId());
    }

    /** A command let in is checked again in its campaign's turn, and the connections closed after it as for one just sent. */
    @Test
    void aCommandLetInIsCheckedAgainInItsTurn() {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        Message<byte[]> roll = send("/app/session/" + campaign + "/roll", login(player));
        assertThat(guard.preSend(roll, null)).isSameAs(roll);
        when(check.inTurn(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        assertThat(guard.stillHolds(roll)).isTrue();

        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.GONE);
        when(check.inTurn(any())).thenReturn(ConnectionCheck.Verdict.GONE);
        assertThat(guard.stillHolds(roll)).isFalse();
        verify(sockets, never()).close(player.participantId()); // not in the turn
        guard.closeEnded(roll);
        verify(sockets).close(player.participantId());
    }

    /**
     * A command of a game master whose role changed: from a connection still open, all of the participant's
     * connections close, to connect again with their new role; from one the change closed already (a command that was
     * still waiting on it), that connection alone, so that their new connections stay.
     */
    @Test
    void aCommandFromADemotedLoginClosesAllTheirConnections_butOnlyItsOwnWhenThatHasEnded() throws Exception {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.DEMOTED);
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.GM);

        assertThat(guard.preSend(commandOn("open-1", gm, attributesOf(gm, false)), null)).as("dropped").isNull();
        verify(sockets).close(gm.participantId(), ParticipantSockets.ROLE_CHANGED);
        verify(sockets, never()).closeConnection(any(), any());

        assertThat(guard.preSend(commandOn("ended-1", gm, attributesOf(gm, true)), null)).as("dropped").isNull();
        verify(sockets).closeConnection(gm.participantId(), "ended-1");
        verify(sockets).close(any(), any()); // still only the first time
    }

    private static Message<byte[]> commandOn(String connectionId, ParticipantPrincipal sender,
                                             Map<String, Object> attributes) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SEND);
        accessor.setDestination("/app/session/" + sender.sessionId() + "/roll");
        accessor.setUser(login(sender));
        accessor.setSessionId(connectionId);
        accessor.setSessionAttributes(attributes);
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    /** The attributes of a connection of the participant that {@link ParticipantSockets} let in, ended if asked to. */
    private static Map<String, Object> attributesOf(ParticipantPrincipal participant, boolean ended) throws Exception {
        ConnectionCheck opens = mock(ConnectionCheck.class);
        when(opens.opening(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        WebSocketHandler handler = new ParticipantSockets(opens, new WaitingFrames(), new ClientFrames())
                .decorate(mock(WebSocketHandler.class));
        Map<String, Object> attributes = new ConcurrentHashMap<>();
        WebSocketSession session = mock(WebSocketSession.class);
        when(session.getPrincipal()).thenReturn(participant);
        when(session.getAttributes()).thenReturn(attributes);
        when(session.getId()).thenReturn("s-" + ended);
        handler.afterConnectionEstablished(session);
        if (ended) {
            handler.afterConnectionClosed(session, CloseStatus.NORMAL);
        }
        return attributes;
    }

    @Test
    void aCommandForAnotherCampaignIsRefused() {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);

        assertThat(guard.preSend(send("/app/session/" + UUID.randomUUID() + "/roll", login(player)), null))
                .as("dropped").isNull();
    }

    @Test
    void aCommandForTheSendersOwnCampaignInCapitalsGoesThrough() {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        Message<byte[]> roll = send("/app/session/" + campaign.toString().toUpperCase(Locale.ROOT) + "/roll",
                login(player));

        assertThat(guard.preSend(roll, null)).isSameAs(roll);
    }

    /**
     * The handler reads the id without its leading zeros as the same id, but the command would not take the
     * campaign's turn (nor be checked as the campaign's): it is refused.
     */
    @Test
    void aCommandWithTheCampaignsIdSpelledOtherwiseIsRefused() {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        UUID leadingZeros = UUID.fromString("0a2b3c4d-0e1f-4a2b-8c3d-0e1f2a3b4c5d");
        ParticipantPrincipal there = new ParticipantPrincipal(UUID.randomUUID(), leadingZeros, Role.PLAYER);
        String spelled = "a2b3c4d-e1f-4a2b-8c3d-e1f2a3b4c5d";
        assertThat(UUID.fromString(spelled)).isEqualTo(leadingZeros);

        assertThat(guard.preSend(send("/app/session/" + spelled + "/roll", login(there)), null)).as("dropped").isNull();
    }

    /** Every handler is a campaign's: a command not for the campaign right after /app/session/ is refused. */
    @ParameterizedTest
    @ValueSource(strings = {"/app/session/ %s/roll", "/app/session/%s /roll", "/app/session/+%s/roll", "/app/roll",
            "/app/session/roll", "/app/session/%s", "/app/x/session/%s/roll"})
    void aCommandForNoCampaignWrittenAsOneIsRefused(String destination) {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);

        assertThat(guard.preSend(send(destination.formatted(campaign), login(player)), null)).as("dropped").isNull();
    }

    @Test
    void aCommandForACampaignWithoutACampaignLoginIsRefused() {
        assertThat(guard.preSend(send("/app/session/" + campaign + "/roll", null), null)).as("dropped").isNull();
    }

    /** A frame of the command, to the destination (none if null), from the player. */
    private Message<byte[]> frameOf(StompCommand command, String destination) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
        accessor.setDestination(destination);
        accessor.setUser(login(player));
        accessor.setSessionId("tab-1");
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    /** The commands the app's client sends go through (see below), and heart-beats; no other command does. */
    @ParameterizedTest
    @EnumSource(value = StompCommand.class, names = {"MESSAGE", "ERROR", "RECEIPT", "CONNECTED", "ACK", "NACK", "BEGIN",
            "COMMIT", "ABORT", "UNSUBSCRIBE"})
    void onlyTheCommandsTheAppsClientSendsGoThrough(StompCommand command) {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);

        assertThat(guard.preSend(frameOf(command, BoardEventPublisher.gmTopic(campaign)), null)).isNull();
        assertThat(guard.preSend(frameOf(command, "/user/" + UUID.randomUUID() + "/queue/roll"), null)).isNull();
        assertThat(guard.preSend(frameOf(command, "/app/session/" + campaign + "/roll"), null)).isNull();
        assertThat(guard.preSend(frameOf(command, null), null)).isNull();
    }

    /** Connecting and disconnecting concern the connection alone, and name no destination. */
    @ParameterizedTest
    @EnumSource(value = StompCommand.class, names = {"CONNECT", "STOMP", "DISCONNECT"})
    void connectingAndDisconnectingGoThrough_withoutADestination(StompCommand command) {
        Message<byte[]> frame = frameOf(command, null);

        assertThat(guard.preSend(frame, null)).isSameAs(frame);
        assertThat(guard.preSend(frameOf(command, "/app/x"), null)).isNull();
        assertThat(guard.preSend(frameOf(command, BoardEventPublisher.playersTopic(campaign)), null)).isNull();
    }

    @Test
    void heartBeatsGoThrough() {
        Message<byte[]> heartBeat = MessageBuilder.createMessage(new byte[0],
                StompHeaderAccessor.createForHeartbeat().getMessageHeaders());

        assertThat(guard.preSend(heartBeat, null)).isSameAs(heartBeat);
    }

    @Nested
    class Subscribing {

        private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.GM);

        Subscribing() {
            when(check.now(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        }

        private int connections;

        /** A subscription to the destination, as a connection of its own makes it (so each is its first). */
        private Message<byte[]> subscribe(String destination, Principal user) {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
            accessor.setDestination(destination);
            accessor.setUser(user);
            accessor.setSessionId("connection-" + ++connections);
            accessor.setSubscriptionId("sub-1");
            return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
        }

        private boolean allowed(String destination, ParticipantPrincipal participant) {
            Message<byte[]> subscription = subscribe(destination, login(participant));
            return guard.preSend(subscription, null) == subscription;
        }

        @Test
        void everybodyMayListenToTheirCampaignsPlayersTopic_onlyTheGmToItsGmTopic() {
            assertThat(allowed(BoardEventPublisher.playersTopic(campaign), player)).isTrue();
            assertThat(allowed(BoardEventPublisher.playersTopic(campaign), gm)).isTrue();
            assertThat(allowed(BoardEventPublisher.gmTopic(campaign), gm)).isTrue();
            assertThat(allowed(BoardEventPublisher.gmTopic(campaign), player)).isFalse();
        }

        @Test
        void nobodyMayListenToAnotherCampaignsTopics() {
            UUID other = UUID.randomUUID();

            assertThat(allowed(BoardEventPublisher.playersTopic(other), gm)).isFalse();
            assertThat(allowed(BoardEventPublisher.gmTopic(other), gm)).isFalse();
        }

        @Test
        void onlyTheTwoBoardTopicsOfTheCampaignMayBeListenedTo() {
            String own = "/topic/session/" + campaign;

            assertThat(allowed(own, gm)).isFalse();
            assertThat(allowed(own + "/board", gm)).isFalse();
            assertThat(allowed(own + "/board/gm/more", gm)).isFalse();
            assertThat(allowed("/topic/session/" + campaign.toString().toUpperCase(Locale.ROOT) + "/board/players",
                    gm)).as("the campaign written otherwise").isFalse();
            assertThat(allowed("/topic/session/not-a-campaign/board/players", gm)).isFalse();
            assertThat(allowed("/topic/everything", gm)).isFalse();
        }

        @ParameterizedTest
        @ValueSource(strings = {"/user/queue/errors", "/user/queue/gm-view", "/user/queue/roll",
                "/user/queue/handout", "/user/queue/sheet", "/user/queue/added"})
        void theirOwnQueuesAreOpenToEverybody(String queue) {
            assertThat(allowed(queue, player)).isTrue();
            assertThat(allowed(queue, gm)).isTrue();
        }

        /** Only the six names, as they are written: none other, however near, and no name with wildcards in it. */
        @ParameterizedTest
        @ValueSource(strings = {"/user/queue/", "/user/queue/other", "/user/queue/errors/more", "/user/queue/ROLL",
                "/user/queue/roll ", "/user/queue/*", "/user/queue/**", "/user/queue/roll*", "/user/queue/r?ll",
                "/user/queue/{name}", "/user/queue/{name:.*}", "/user/queue/{name:.*)|(.*}", "/user/topic/errors",
                "/user/queue//errors", "/user/queue/errors/../roll", "/queue/errors", "/queue/roll-user1"})
        void onlyTheQueuesTheAppUsesMayBeSubscribedTo_byTheirExactNames(String destination) {
            assertThat(allowed(destination, player)).isFalse();
            assertThat(allowed(destination, gm)).isFalse();
        }

        /** Each connection's attributes, which every frame of the connection carries, by its {@code tab}. */
        private final Map<String, Map<String, Object>> attributes = new HashMap<>();

        /** A frame of the command about a subscription, on a connection ({@code tab}). */
        private Message<byte[]> frame(StompCommand command, String tab, String id, String destination) {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
            accessor.setUser(login(player));
            accessor.setSessionId(tab);
            accessor.setSessionAttributes(attributes.computeIfAbsent(tab, _ -> new ConcurrentHashMap<>()));
            accessor.setSubscriptionId(id);
            accessor.setDestination(destination);
            return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
        }

        private boolean subscribes(String tab, String id, String destination) {
            Message<byte[]> subscription = frame(StompCommand.SUBSCRIBE, tab, id, destination);
            return guard.preSend(subscription, null) == subscription;
        }

        /** Each event to the destination would be sent to it once more for every time it subscribed. */
        @Test
        void aConnectionSubscribesToADestinationOnce() {
            String players = BoardEventPublisher.playersTopic(campaign);

            assertThat(subscribes("tab-1", "sub-1", players)).isTrue();
            assertThat(subscribes("tab-1", "sub-2", players)).as("again").isFalse();
            assertThat(subscribes("tab-2", "sub-1", players)).as("another connection").isTrue();
        }

        /** The broker keeps a connection's subscription by its id: a second one under that id would not be its own. */
        @Test
        void aSubscriptionsIdNamesOneSubscriptionOfTheConnection() {
            assertThat(subscribes("tab-1", "sub-1", "/user/queue/errors")).isTrue();

            assertThat(subscribes("tab-1", "sub-1", "/user/queue/roll")).as("under the same id").isFalse();
            assertThat(subscribes("tab-2", "sub-1", "/user/queue/roll")).as("another connection").isTrue();
            assertThat(subscribes("tab-1", "sub-2", "/user/queue/roll")).as("under an id of its own").isTrue();
        }

        @Test
        void aSubscriptionNamesAnId() {
            assertThat(guard.preSend(frame(StompCommand.SUBSCRIBE, "tab-1", null, "/user/queue/errors"), null))
                    .isNull();
            assertThat(guard.connections()).isZero();
        }

        /**
         * The app's client never unsubscribes: it ends its connection. A connection keeps its subscriptions until then,
         * however it asks to end one, so it may not subscribe to their destinations again.
         */
        @Test
        void aConnectionKeepsItsSubscriptionsUntilItEnds() {
            String players = BoardEventPublisher.playersTopic(campaign);
            assertThat(subscribes("tab-1", "sub-1", players)).isTrue();

            for (String destination : Arrays.asList(null, "/app/x", players)) {
                Message<byte[]> unsubscription = frame(StompCommand.UNSUBSCRIBE, "tab-1", "sub-1", destination);
                assertThat(guard.preSend(unsubscription, null)).as(destination).isNull();
            }

            assertThat(subscribes("tab-1", "sub-2", players)).as("still subscribed").isFalse();
        }

        /**
         * Once a connection ends, its subscriptions are forgotten, and it subscribes to nothing more: what it sent
         * before its end may still be waiting to be handled after it.
         */
        @Test
        void aConnectionsSubscriptionsAreForgottenWhenItEnds_andItSubscribesToNothingMore() {
            assertThat(subscribes("tab-1", "sub-1", "/user/queue/errors")).isTrue();
            assertThat(guard.connections()).isOne();

            Message<byte[]> disconnect = frame(StompCommand.DISCONNECT, "tab-1", null, null);
            assertThat(guard.preSend(disconnect, null)).isSameAs(disconnect);

            assertThat(guard.connections()).isZero();
            assertThat(subscribes("tab-1", "sub-2", "/user/queue/roll")).as("after its end").isFalse();
            assertThat(guard.connections()).isZero();
            assertThat(subscribes("tab-2", "sub-1", "/user/queue/errors")).as("another connection").isTrue();
        }

        /** A connection that has ended does not connect again: the broker keeps no session of it. */
        @ParameterizedTest
        @EnumSource(value = StompCommand.class, names = {"CONNECT", "STOMP"})
        void aConnectionThatHasEndedDoesNotConnectAgain(StompCommand connecting) {
            Message<byte[]> before = frame(connecting, "tab-1", null, null);
            assertThat(guard.preSend(before, null)).as("before its end").isSameAs(before);

            guard.preSend(frame(StompCommand.DISCONNECT, "tab-1", null, null), null);

            assertThat(guard.preSend(frame(connecting, "tab-1", null, null), null)).as("after its end").isNull();
            Message<byte[]> another = frame(connecting, "tab-2", null, null);
            assertThat(guard.preSend(another, null)).as("another connection").isSameAs(another);
        }

        /**
         * A DISCONNECT that names a destination is dropped, but Spring may hand it to the broker all the same, which
         * then ends the connection there: it ends it here too.
         */
        @Test
        void aDisconnectNamingADestinationEndsTheConnectionAllTheSame() {
            String players = BoardEventPublisher.playersTopic(campaign);
            assertThat(subscribes("tab-1", "sub-1", players)).isTrue();

            assertThat(guard.preSend(frame(StompCommand.DISCONNECT, "tab-1", null, players), null)).isNull();

            assertThat(guard.keepsSubscriptionsOf("tab-1")).isFalse();
            assertThat(subscribes("tab-1", "sub-2", players)).as("after its end").isFalse();
            assertThat(guard.preSend(frame(StompCommand.CONNECT, "tab-1", null, null), null)).as("connecting").isNull();
        }

        /**
         * The broker may handle a connection's CONNECT after its DISCONNECT: it is then handed the end again, so that
         * it keeps no session of the connection. Only then, and only the broker.
         */
        @Test
        void theBrokerIsHandedTheEndAgainWhenItHandledAConnectAfterTheConnectionEnded() {
            SimpleBrokerMessageHandler broker = mock(SimpleBrokerMessageHandler.class);
            MessageHandler other = mock(MessageHandler.class);
            Message<byte[]> connect = frame(StompCommand.CONNECT, "tab-1", null, null);
            guard.afterMessageHandled(connect, null, broker, null);
            verify(broker, never()).handleMessage(any());

            guard.preSend(frame(StompCommand.DISCONNECT, "tab-1", null, null), null);
            guard.afterMessageHandled(connect, null, other, null);
            guard.afterMessageHandled(frame(StompCommand.SEND, "tab-1", null, "/app/x"), null, broker, null);
            verify(other, never()).handleMessage(any());
            verify(broker, never()).handleMessage(any());

            guard.afterMessageHandled(connect, null, broker, null);
            @SuppressWarnings("unchecked")
            ArgumentCaptor<Message<?>> end = ArgumentCaptor.forClass(Message.class);
            verify(broker).handleMessage(end.capture());
            assertThat(SimpMessageHeaderAccessor.getMessageType(end.getValue().getHeaders()))
                    .isEqualTo(SimpMessageType.DISCONNECT);
            assertThat(SimpMessageHeaderAccessor.getSessionId(end.getValue().getHeaders())).isEqualTo("tab-1");
        }

        /**
         * The handler of user destinations may handle a subscription to one of the connection's own queues after the
         * connection's DISCONNECT: it is then handed the end again, so that it keeps no sender for the connection.
         * Only then, and only that handler.
         */
        @Test
        void theHandlerOfUserDestinationsIsHandedTheEndAgainWhenItHandledASubscriptionAfterTheConnectionEnded() {
            UserDestinationMessageHandler userDestinations = mock(UserDestinationMessageHandler.class);
            SimpleBrokerMessageHandler broker = mock(SimpleBrokerMessageHandler.class);
            Message<byte[]> subscribe = frame(StompCommand.SUBSCRIBE, "tab-1", "sub-1", "/user/queue/errors");
            guard.afterMessageHandled(subscribe, null, userDestinations, null);
            verify(userDestinations, never()).handleMessage(any());

            guard.preSend(frame(StompCommand.DISCONNECT, "tab-1", null, null), null);
            guard.afterMessageHandled(subscribe, null, broker, null);
            guard.afterMessageHandled(frame(StompCommand.CONNECT, "tab-1", null, null), null, userDestinations, null);
            verify(broker, never()).handleMessage(any());
            verify(userDestinations, never()).handleMessage(any());

            guard.afterMessageHandled(subscribe, null, userDestinations, null);
            @SuppressWarnings("unchecked")
            ArgumentCaptor<Message<?>> end = ArgumentCaptor.forClass(Message.class);
            verify(userDestinations).handleMessage(end.capture());
            assertThat(SimpMessageHeaderAccessor.getMessageType(end.getValue().getHeaders()))
                    .isEqualTo(SimpMessageType.DISCONNECT);
            assertThat(SimpMessageHeaderAccessor.getSessionId(end.getValue().getHeaders())).isEqualTo("tab-1");
        }

        /** The connection may disconnect at any time, while the participant is being checked too. */
        @Test
        void aConnectionThatDisconnectsWhileItsSubscriptionIsCheckedKeepsNone() {
            when(check.now(any())).thenAnswer(_ -> {
                guard.preSend(frame(StompCommand.DISCONNECT, "tab-1", null, null), null);
                return ConnectionCheck.Verdict.HOLDS;
            });

            assertThat(subscribes("tab-1", "sub-1", "/user/queue/errors")).isFalse();
            assertThat(guard.connections()).isZero();
        }

        /** The participant is checked (which may ask the database) only for a subscription that may be kept. */
        @Test
        void theParticipantIsCheckedOnlyForASubscriptionThatMayBeKept() {
            assertThat(subscribes("tab-1", "sub-1", "/user/queue/errors")).isTrue();
            clearInvocations(check);

            assertThat(subscribes("tab-1", "sub-2", "/user/queue/other")).isFalse();
            assertThat(subscribes("tab-1", "sub-3", BoardEventPublisher.gmTopic(campaign))).as("a GM's").isFalse();
            assertThat(subscribes("tab-1", "sub-4", "/user/queue/errors")).as("again").isFalse();
            assertThat(subscribes("tab-1", "sub-1", "/user/queue/roll")).as("its id again").isFalse();
            assertThat(guard.preSend(frame(StompCommand.SUBSCRIBE, "tab-1", null, "/user/queue/roll"), null))
                    .as("without an id").isNull();
            verify(check, never()).now(any());
        }

        /** What a connection may hold: its own queues and its campaign's players' topic (a player's), once each. */
        @Test
        void aConnectionHoldsTheDestinationsTheAppUses_eachOnce() {
            List<String> destinations = new ArrayList<>(InboundGuard.USER_QUEUES);
            destinations.add(BoardEventPublisher.playersTopic(campaign));
            for (int i = 0; i < destinations.size(); i++) {
                assertThat(subscribes("tab-1", "sub-" + i, destinations.get(i))).as(destinations.get(i)).isTrue();
            }

            for (String destination : destinations) {
                assertThat(subscribes("tab-1", "sub-again", destination)).as(destination).isFalse();
            }
            assertThat(subscribes("tab-1", "sub-more", "/user/queue/more")).isFalse();
        }
    }
}
