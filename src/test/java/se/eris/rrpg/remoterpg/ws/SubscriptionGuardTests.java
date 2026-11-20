package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** A command for a campaign is let through only from a login in that campaign, whatever its handler checks. */
class SubscriptionGuardTests {

    private final ConnectionCheck check = mock(ConnectionCheck.class);
    private final SubscriptionGuard guard = new SubscriptionGuard(check, mock(ParticipantSockets.class));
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

    @Test
    void aCommandForAnotherCampaignIsRefused() {
        when(check.forCommand(any())).thenReturn(ConnectionCheck.Verdict.HOLDS);

        assertThatThrownBy(() -> guard.preSend(send("/app/session/" + UUID.randomUUID() + "/roll", login(player)),
                null)).isInstanceOf(MessagingException.class);
    }

    @Test
    void aCommandForACampaignWithoutACampaignLoginIsRefused() {
        assertThatThrownBy(() -> guard.preSend(send("/app/session/" + campaign + "/roll", null), null))
                .isInstanceOf(MessagingException.class);
    }
}
