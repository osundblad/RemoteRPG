package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;

import java.util.Optional;
import java.util.UUID;

/**
 * Who owns table projects: the user signed in on this browser, if they are approved (see
 * AccessControl.md). {@link CampaignLoginFilter} makes each request the tab's campaign login, so the sign-in is read
 * from the HTTP session. Without the sign-in gate everyone is the one {@value #LOCAL} owner.
 */
@Component
public class GeneratorOwner {

    public static final String LOCAL = "local";
    private static final String USER = "user:";

    private final RrpgAuthProperties auth;
    private final UserAccess users;

    public GeneratorOwner(RrpgAuthProperties auth, UserAccess users) {
        this.auth = auth;
        this.users = users;
    }

    /** The owner of the user's table projects (see migration V86). */
    public static @NonNull String ofUser(UUID userId) {
        return USER + userId;
    }

    /** The id of the user the owner stands for (see {@link #ofUser}); empty for {@value #LOCAL}. */
    public static @NonNull Optional<UUID> userOf(String owner) {
        return owner.startsWith(USER) ? Optional.of(UUID.fromString(owner.substring(USER.length()))) : Optional.empty();
    }

    /**
     * The owner, or null when sign-in is required and nobody is signed in, or their user may not own projects
     * (not approved yet, or blocked).
     */
    public @Nullable String of(HttpServletRequest request) {
        String owner = approvedOwner(request);
        if (owner != null) {
            return owner;
        }
        return auth.requireSignIn() ? null : LOCAL;
    }

    /**
     * {@code user:} and the signed-in user's id: projects belong to the user, whichever way they sign in and whatever
     * their email (see migration V86). Null unless they are approved. The user and their role are read once.
     */
    private @Nullable String approvedOwner(HttpServletRequest request) {
        return users.currentSignIn(request)
                .filter(signedIn -> signedIn.role().canHost() && signedIn.user() != null)
                .map(signedIn -> ofUser(signedIn.user().getId()))
                .orElse(null);
    }
}
