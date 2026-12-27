package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.Optional;

public final class Principals {

    private Principals() {
    }

    /** Extracts the participant from a servlet or STOMP {@link Principal}; 401 if there is none. */
    public static @NonNull ParticipantPrincipal from(Principal principal) {
        return find(principal).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not logged in"));
    }

    /** The participant of a servlet or STOMP {@link Principal}; empty without a campaign login. */
    public static @NonNull Optional<ParticipantPrincipal> find(Principal principal) {
        if (principal instanceof Authentication auth && auth.getPrincipal() instanceof ParticipantPrincipal pp) {
            return Optional.of(pp);
        }
        if (principal instanceof ParticipantPrincipal pp) {
            return Optional.of(pp);
        }
        return Optional.empty();
    }

    /**
     * What the principal's campaign login was kept with (see {@link SessionLogin}), from its details
     * ({@link #detailsOf}); a guest's place's ({@link UserAccess.KeptWith#GUEST}) for one that does not say.
     */
    public static UserAccess.KeptWith keptWithOf(Principal principal) {
        return detailsOf(principal).map(LoginDetails::keptWith).orElse(UserAccess.KeptWith.GUEST);
    }

    /**
     * What the principal's campaign login was let in with, which {@link CampaignLoginFilter} keeps as the details of
     * the request's authentication, a WebSocket connection's user from its handshake on; empty for one that does not
     * say.
     */
    public static Optional<LoginDetails> detailsOf(Principal principal) {
        return principal instanceof Authentication auth && auth.getDetails() instanceof LoginDetails details
                ? Optional.of(details)
                : Optional.empty();
    }

    /**
     * The id of the HTTP session the principal's campaign login was read from ({@link LoginDetails#httpSessionId}): a
     * WebSocket connection's as its handshake had it; null for one that does not say.
     */
    public static @Nullable String httpSessionOf(@Nullable Principal principal) {
        return detailsOf(principal).map(LoginDetails::httpSessionId).orElse(null);
    }

    /**
     * Whether a handler's parameter takes the campaign login: a {@link ParticipantPrincipal}, or an {@link Optional}
     * of one for a handler that does without a login itself.
     */
    public static boolean isLogin(MethodParameter parameter) {
        return parameter.nestedIfOptional().getNestedParameterType() == ParticipantPrincipal.class;
    }

    /**
     * The value of a parameter that {@link #isLogin takes the login}, from the user of the request or message: the
     * login, 401 "Not logged in" without one (as {@link #from}), or for an {@link Optional} the login if any.
     */
    public static Object login(MethodParameter parameter, Principal user) {
        return parameter.getParameterType() == Optional.class ? find(user) : from(user);
    }
}
