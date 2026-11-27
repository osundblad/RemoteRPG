package se.eris.rrpg.remoterpg.ws;

import org.springframework.core.MethodParameter;
import org.springframework.messaging.Message;
import org.springframework.messaging.handler.invocation.HandlerMethodArgumentResolver;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;

/**
 * Gives a STOMP handler's {@link ParticipantPrincipal} parameter the connection's campaign login, 401 "Not logged in"
 * without one, and an {@code Optional<ParticipantPrincipal>} parameter the login if there is one (see
 * {@link Principals#login}).
 */
public class StompLoginResolver implements HandlerMethodArgumentResolver {

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return Principals.isLogin(parameter);
    }

    @Override
    public Object resolveArgument(MethodParameter parameter, Message<?> message) {
        return Principals.login(parameter, SimpMessageHeaderAccessor.getUser(message.getHeaders()));
    }
}
