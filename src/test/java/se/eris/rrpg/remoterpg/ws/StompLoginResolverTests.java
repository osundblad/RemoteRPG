package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.Principal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * A STOMP handler's {@link ParticipantPrincipal} parameter is the connection's campaign login, 401 without one; an
 * {@code Optional} of one is empty without one; a plain {@link Principal} is left to Spring.
 */
class StompLoginResolverTests {

    private final StompLoginResolver resolver = new StompLoginResolver();
    private final ParticipantPrincipal login =
            new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);

    /** The kinds of parameter a handler may have. */
    @SuppressWarnings("unused")
    private void handler(ParticipantPrincipal actor, Optional<ParticipantPrincipal> maybe, Principal principal) {
    }

    private static MethodParameter parameter(int index) throws NoSuchMethodException {
        return new MethodParameter(StompLoginResolverTests.class.getDeclaredMethod("handler",
                ParticipantPrincipal.class, Optional.class, Principal.class), index);
    }

    private Object resolve(int index, Principal user) throws Exception {
        SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.create();
        headers.setUser(user);
        Message<byte[]> message = MessageBuilder.createMessage(new byte[0], headers.getMessageHeaders());
        return resolver.resolveArgument(parameter(index), message);
    }

    @Test
    void takesTheLoginAndAnOptionalOfIt_notAPlainPrincipal() throws Exception {
        assertThat(resolver.supportsParameter(parameter(0))).isTrue();
        assertThat(resolver.supportsParameter(parameter(1))).isTrue();
        assertThat(resolver.supportsParameter(parameter(2))).isFalse();
    }

    /** The connection's user is the authentication of its handshake, with the login inside. */
    @Test
    void givesTheConnectionsCampaignLogin() throws Exception {
        Principal user = UsernamePasswordAuthenticationToken.authenticated(login, null, List.of());

        assertThat(resolve(0, user)).isEqualTo(login);
        assertThat(resolve(1, user)).isEqualTo(Optional.of(login));
    }

    @Test
    void withoutALoginTheLoginIsRefusedWith401_andTheOptionalIsEmpty() throws Exception {
        assertThatThrownBy(() -> resolve(0, null)).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
            assertThat(e.getReason()).isEqualTo("Not logged in");
        });
        assertThat(resolve(1, null)).isEqualTo(Optional.empty());
    }
}
