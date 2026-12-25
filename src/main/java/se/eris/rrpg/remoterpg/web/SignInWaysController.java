package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.SignInWayDto;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.SignInWays;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** The ways to sign in: a user's own (the home page), and those of a user for an admin (the Users page). */
@RestController
public class SignInWaysController {

    /** How long after signing in a user may remove the way they signed in with. */
    static final Duration FRESH = Duration.ofMinutes(10);

    private final SignInWays ways;
    private final SignInRemoval removal;
    private final UserAccess access;
    private final Authorization authorization;
    private final ParticipantSockets sockets;
    private final Clock clock;

    @Autowired
    public SignInWaysController(SignInWays ways, SignInRemoval removal, UserAccess access,
                                Authorization authorization, ParticipantSockets sockets) {
        this(ways, removal, access, authorization, sockets, Clock.systemUTC());
    }

    SignInWaysController(SignInWays ways, SignInRemoval removal, UserAccess access, Authorization authorization,
                         ParticipantSockets sockets, Clock clock) {
        this.ways = ways;
        this.removal = removal;
        this.access = access;
        this.authorization = authorization;
        this.sockets = sockets;
        this.clock = clock;
    }

    /** The signed-in user's ways to sign in, the oldest first. */
    @GetMapping("/api/me/sign-ins")
    public List<SignInWayDto> own(HttpServletRequest request) {
        UserAccess.SignedIn me = me(request);
        return ways.own(me.user().getId(), with(me, request), sockets::openWith);
    }

    /**
     * Removes one of the signed-in user's ways to sign in, and signs out the browsers signed in with it: this one too,
     * when it is the one in use here.
     */
    @DeleteMapping("/api/me/sign-ins/{wayId}")
    public void removeOwn(@PathVariable UUID wayId, HttpServletRequest request) {
        UserAccess.SignedIn me = me(request);
        ways.removeOwn(me.user().getId(), with(me, request), wayId).ifPresent(way -> {
            removal.removed(way, false);
            if (way.getProvider() == me.account().provider() && way.getSubject().equals(me.account().subject())) {
                HttpSession session = request.getSession(false);
                if (session != null) {
                    session.invalidate();
                }
                SecurityContextHolder.clearContext();
            }
        });
    }

    /** A user's ways to sign in, the oldest first, for an admin. */
    @GetMapping("/api/admin/users/{userId}/sign-ins")
    public List<SignInWayDto> of(@PathVariable UUID userId, Authentication authentication,
                                 HttpServletRequest request) {
        return ways.of(actor(authentication, request), userId, sockets::openWith);
    }

    /** An admin removes one of a user's ways to sign in; the browsers signed in with it are signed out. */
    @DeleteMapping("/api/admin/users/{userId}/sign-ins/{wayId}")
    public void removeFor(@PathVariable UUID userId, @PathVariable UUID wayId, Authentication authentication,
                          HttpServletRequest request) {
        ways.removeFor(actor(authentication, request), userId, wayId).ifPresent(way -> removal.removed(way, true));
    }

    /** The user signed in on this browser; 401 for none. */
    private UserAccess.SignedIn me(HttpServletRequest request) {
        return access.currentSignIn(request).filter(signedIn -> signedIn.user() != null)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first"));
    }

    /**
     * The sign-in the browser asks with. Every sign-in moves the browser to a new HTTP session (see
     * {@link se.eris.rrpg.remoterpg.security.SessionLogin#prepareForSignIn}), and nothing else does once it is signed
     * in, so the session is as old as the sign-in.
     */
    private SignInWays.SignedInWith with(UserAccess.SignedIn me, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        Instant signedInAt = session == null ? null : Instant.ofEpochMilli(session.getCreationTime());
        boolean justNow = signedInAt != null && signedInAt.isAfter(clock.instant().minus(FRESH));
        return new SignInWays.SignedInWith(me.account(), justNow ? signedInAt : null);
    }

    private Users.Actor actor(Authentication authentication, HttpServletRequest request) {
        return new Users.Actor(authorization.administratorRole(authentication),
                access.currentUserId(request).orElse(null));
    }
}
