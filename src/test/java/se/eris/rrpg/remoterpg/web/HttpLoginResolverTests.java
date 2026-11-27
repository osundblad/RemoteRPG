package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.web.context.request.ServletWebRequest;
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
 * A controller's {@link ParticipantPrincipal} parameter is the request's campaign login, 401 without one; an
 * {@code Optional} of one is empty without one; any other parameter is not the resolver's.
 */
class HttpLoginResolverTests {

    private final HttpLoginResolver resolver = new HttpLoginResolver();
    private final ParticipantPrincipal login = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);

    /** The kinds of parameter a handler may have. */
    @SuppressWarnings("unused")
    private void handler(ParticipantPrincipal actor, Optional<ParticipantPrincipal> maybe, Principal principal,
                         Optional<String> other, String text) {
    }

    private static MethodParameter parameter(int index) throws NoSuchMethodException {
        return new MethodParameter(HttpLoginResolverTests.class.getDeclaredMethod("handler",
                ParticipantPrincipal.class, Optional.class, Principal.class, Optional.class, String.class), index);
    }

    private Object resolve(int index, Principal user) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setUserPrincipal(user);
        return resolver.resolveArgument(parameter(index), null, new ServletWebRequest(request), null);
    }

    /** As Spring Security gives it: the campaign login inside the request's authentication. */
    private Principal authenticated() {
        return UsernamePasswordAuthenticationToken.authenticated(login, null, List.of());
    }

    @Test
    void takesTheLoginAndAnOptionalOfIt_only() throws Exception {
        assertThat(resolver.supportsParameter(parameter(0))).isTrue();
        assertThat(resolver.supportsParameter(parameter(1))).isTrue();
        assertThat(resolver.supportsParameter(parameter(2))).isFalse();
        assertThat(resolver.supportsParameter(parameter(3))).isFalse();
        assertThat(resolver.supportsParameter(parameter(4))).isFalse();
    }

    @Test
    void givesTheRequestsCampaignLogin() throws Exception {
        assertThat(resolve(0, authenticated())).isEqualTo(login);
        assertThat(resolve(1, authenticated())).isEqualTo(Optional.of(login));
    }

    @Test
    void withoutALoginTheLoginIsRefusedWith401_andTheOptionalIsEmpty() throws Exception {
        Principal signedInOnly = UsernamePasswordAuthenticationToken.authenticated("someone", null, List.of());
        for (Principal user : new Principal[]{null, signedInOnly}) {
            assertThatThrownBy(() -> resolve(0, user)).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
                assertThat(e.getReason()).isEqualTo("Not logged in");
            });
            assertThat(resolve(1, user)).isEqualTo(Optional.empty());
        }
    }
}
