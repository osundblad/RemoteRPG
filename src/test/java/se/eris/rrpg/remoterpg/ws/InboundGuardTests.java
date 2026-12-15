package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.Principal;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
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

    @Nested
    class Subscribing {

        private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.GM);

        Subscribing() {
            when(check.now(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);
        }

        private static Message<byte[]> subscribe(String destination, Principal user) {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
            accessor.setDestination(destination);
            accessor.setUser(user);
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

        @Test
        void theirOwnQueuesAreOpenToEverybody() {
            assertThat(allowed("/user/queue/errors", player)).isTrue();
        }

        /** A frame of the command about a subscription, on a connection ({@code tab}). */
        private Message<byte[]> frame(StompCommand command, String tab, String id, String destination) {
            StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
            accessor.setUser(login(player));
            accessor.setSessionId(tab);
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
        void aConnectionSubscribesToADestinationOnce_untilItUnsubscribes() {
            String players = BoardEventPublisher.playersTopic(campaign);

            assertThat(subscribes("tab-1", "sub-1", players)).isTrue();
            assertThat(subscribes("tab-1", "sub-2", players)).as("again").isFalse();
            assertThat(subscribes("tab-2", "sub-1", players)).as("another connection").isTrue();

            guard.preSend(frame(StompCommand.UNSUBSCRIBE, "tab-1", "sub-1", null), null);
            assertThat(subscribes("tab-1", "sub-3", players)).isTrue();
        }

        @Test
        void aConnectionsSubscriptionsAreForgottenWhenItEnds() {
            assertThat(subscribes("tab-1", "sub-1", "/user/queue/errors")).isTrue();
            assertThat(guard.connections()).isOne();

            guard.preSend(frame(StompCommand.DISCONNECT, "tab-1", null, null), null);

            assertThat(guard.connections()).isZero();
            assertThat(subscribes("tab-1", "sub-1", "/user/queue/errors")).isTrue();
        }

        @Test
        void aConnectionSubscribesToSoManyDestinationsAtMost() {
            for (int i = 0; i < InboundGuard.MAX_SUBSCRIPTIONS; i++) {
                assertThat(subscribes("tab-1", "sub-" + i, "/user/queue/q" + i)).isTrue();
            }

            assertThat(subscribes("tab-1", "sub-more", "/user/queue/more")).isFalse();
        }
    }
}
