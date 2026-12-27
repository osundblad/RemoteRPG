package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;

import java.util.Optional;
import java.util.UUID;

/**
 * What a request was let in with, checked again once its body has arrived (see AccessControl.md): the sign-in and the
 * campaign login {@link CampaignLoginFilter} found as the request arrived must still count as they did then, the same
 * user with at least the same role, and the same place with at least the same role. Its body can take as long to
 * arrive as its sender likes, and the request is handled only then: a block, a takeover of the place or a role taken
 * away in the meantime would otherwise not reach it. A role gained meanwhile changes nothing: the request is handled
 * with the roles it was let in with.
 */
@Component
public class LetIn {

    /** The request attribute that holds the campaign login the request was let in with (empty for none). */
    private static final String ATTRIBUTE = LetIn.class.getName();

    /** A campaign login as the request was let in with it: as kept in the session, and as it counted then. */
    private record Login(SessionLogin.Kept kept, ParticipantPrincipal as) {
    }

    private final UserAccess users;
    private final SignedInRequests signedInRequests;
    private final VisitsEnded visitsEnded;

    public LetIn(UserAccess users, SignedInRequests signedInRequests, VisitsEnded visitsEnded) {
        this.users = users;
        this.signedInRequests = signedInRequests;
        this.visitsEnded = visitsEnded;
    }

    /**
     * Keeps with the request the campaign login it is let in with: {@code kept} as the session holds it and
     * {@code as} as it counts now; null for none.
     */
    static void keep(HttpServletRequest request, SessionLogin.@Nullable Kept kept, @Nullable ParticipantPrincipal as) {
        request.setAttribute(ATTRIBUTE, Optional.ofNullable(kept == null || as == null ? null : new Login(kept, as)));
    }

    /**
     * Whether the request still counts as it was let in: its sign-in as the same user with at least the same role, and
     * not ended meanwhile on its browser ({@link SignedInRequests}), its campaign login as the same place, a game
     * master's still one, not logged out meanwhile ({@link SessionLogin#loggedOut}), and a superadmin's switch not ended by a sign-in on the browser since ({@link VisitsEnded}).
     * True for a request {@link CampaignLoginFilter} did
     * not let in (a sign-in's own paths), as nothing was kept to check.
     */
    public boolean stillHolds(HttpServletRequest request) {
        if (!(request.getAttribute(ATTRIBUTE) instanceof Optional<?> login)) {
            return true;
        }
        return users.signInStillAsLetIn(request) && signedInRequests.stillSignedIn(request)
                && login.map(Login.class::cast)
                .map(then -> CampaignLoginFilter.current(users, visitsEnded, then.kept(), request)
                        .filter(now -> then.as().role() != Role.GM || now.role() == Role.GM)
                        .filter(now -> !SessionLogin.loggedOut(request, signedInRequests.sessionOf(request),
                                now.participantId()))
                        .isPresent())
                .orElse(true);
    }

    /**
     * As {@link #require(HttpServletRequest)}, for a request about the place its path names, which may be another of
     * the browser's campaign logins than the one it was let in with: refused too when that one was logged out
     * meanwhile.
     */
    public void require(HttpServletRequest request, UUID participantId) {
        require(request);
        if (SessionLogin.loggedOut(request, signedInRequests.sessionOf(request), participantId)) {
            throw notLoggedIn();
        }
    }

    private static ResponseStatusException notLoggedIn() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not logged in");
    }

    /** Refuses, as not logged in, a request that no longer counts as it was let in (see {@link #stillHolds}). */
    public void require(HttpServletRequest request) {
        if (!stillHolds(request)) {
            throw notLoggedIn();
        }
    }
}
