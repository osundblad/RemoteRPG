package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Who works with table projects: the request's campaign login, 401 without one, and the owner of their projects. */
class GeneratorUserResolverTests {

    private final GeneratorOwner owners = mock(GeneratorOwner.class);
    private final GeneratorUserResolver resolver = new GeneratorUserResolver(owners);

    @SuppressWarnings("unused")
    private void handler(GeneratorUser user, ParticipantPrincipal actor) {
    }

    private static MethodParameter parameter(int index) throws NoSuchMethodException {
        return new MethodParameter(GeneratorUserResolverTests.class.getDeclaredMethod("handler",
                GeneratorUser.class, ParticipantPrincipal.class), index);
    }

    @Test
    void takesOnlyAGeneratorUser() throws Exception {
        assertThat(resolver.supportsParameter(parameter(0))).isTrue();
        assertThat(resolver.supportsParameter(parameter(1))).isFalse();
    }

    @Test
    void isTheLogin_withTheOwnerOfTheRequest() throws Exception {
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setUserPrincipal(gm);
        when(owners.of(request)).thenReturn("user:42");

        assertThat(resolver.resolveArgument(parameter(0), null, new ServletWebRequest(request), null))
                .isEqualTo(new GeneratorUser(gm, "user:42"));
    }

    @Test
    void withoutALoginIsRefusedWith401() {
        assertThatThrownBy(() -> resolver.resolveArgument(parameter(0), null,
                new ServletWebRequest(new MockHttpServletRequest()), null))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
    }
}
