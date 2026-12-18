package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.springframework.core.MethodParameter;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.Principals;

/**
 * Gives a controller's {@link GeneratorUser} parameter the request's campaign login, 401 "Not logged in" without one,
 * and the owner of the table projects the request may change.
 */
@Component
public class GeneratorUserResolver implements HandlerMethodArgumentResolver {

    private final GeneratorOwner owners;

    public GeneratorUserResolver(GeneratorOwner owners) {
        this.owners = owners;
    }

    @Override
    public boolean supportsParameter(MethodParameter parameter) {
        return parameter.getParameterType() == GeneratorUser.class;
    }

    @Override
    public @NonNull GeneratorUser resolveArgument(MethodParameter parameter, ModelAndViewContainer container,
                                                  NativeWebRequest request, WebDataBinderFactory binders) {
        HttpServletRequest http = request.getNativeRequest(HttpServletRequest.class);
        return new GeneratorUser(Principals.from(request.getUserPrincipal()), owners.of(http));
    }
}
