package se.eris.rrpg.remoterpg.web;

import org.springframework.core.MethodParameter;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;

/**
 * Gives a controller's {@link ParticipantPrincipal} parameter the request's campaign login, 401 "Not logged in"
 * without one, and an {@code Optional<ParticipantPrincipal>} parameter the login if there is one (see
 * {@link Principals#login}).
 */
public class HttpLoginResolver implements HandlerMethodArgumentResolver {

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return Principals.isLogin(parameter);
    }

    @Override
    public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer container,
                                  NativeWebRequest request, WebDataBinderFactory binders) {
        return Principals.login(parameter, request.getUserPrincipal());
    }
}
