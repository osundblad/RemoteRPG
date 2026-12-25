package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

/**
 * Adding a way to sign in to the account signed in on the browser (see AccessControl.md): only when the user asked for
 * it, with "Also sign in with ..." on the home page, which calls {@link #request} just before the sign-in starts. A
 * sign-in the user did not ask to add is an account of its own, so whoever signs in next on a shared computer does not
 * become the previous person.
 */
@Component
public class SignInLinking {

    /** How long after asking the sign-in may come: time to sign in on the provider's page. */
    static final Duration MAX_AGE = Duration.ofMinutes(15);
    /** The session attribute: the user to add the next sign-in to, and the epoch second they asked. */
    static final String ATTRIBUTE = SignInLinking.class.getName() + ".to";

    private final UserAccess access;
    private final Clock clock;

    @Autowired
    public SignInLinking(UserAccess access) {
        this(access, Clock.systemUTC());
    }

    SignInLinking(UserAccess access, Clock clock) {
        this.access = access;
        this.clock = clock;
    }

    /**
     * Asks for the next sign-in on this browser to become a way to sign in to the account signed in now.
     *
     * @return false when nobody is signed in, so there is no account to add it to
     */
    public boolean request(HttpServletRequest request) {
        Optional<UUID> userId = access.currentUserId(request);
        if (userId.isEmpty()) {
            return false;
        }
        OneTimeValues.keep(request.getSession(), ATTRIBUTE, userId.get().toString(), clock);
        return true;
    }

    /**
     * The account a sign-in completing now is added to: the one that asked for it with {@link #request}, still signed
     * in on this browser, not long ago. Empty otherwise. Asking is used up either way.
     */
    public Optional<UUID> target(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        // As the session is stored: taking it changes this request's copy only
        boolean stands = session != null && SessionLogin.heldNow(request, session).contains(ATTRIBUTE);
        Optional<OneTimeValues.Kept> asked = OneTimeValues.take(session, ATTRIBUTE)
                .filter(kept -> stands && !kept.olderThan(MAX_AGE, clock));
        if (asked.isEmpty()) {
            return Optional.empty();
        }
        UUID userId;
        try {
            userId = UUID.fromString(asked.get().value());
        } catch (IllegalArgumentException e) {
            return Optional.empty();
        }
        return access.currentUserId(request).filter(userId::equals);
    }
}
