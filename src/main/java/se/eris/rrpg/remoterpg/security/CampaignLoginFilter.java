package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.service.Users;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Authenticates a request as the campaign login it names (see {@link SessionLogin}), for this request only, in the
 * participant's role as it is now. A login whose participant no longer exists (removed by the GM, or the campaign
 * deleted), or is a user who has been blocked, authenticates nothing.
 * <p>
 * A sign-in (Google, Discord or Telegram) kept in the HTTP session gets the roles its user has now (see
 * {@link UserAccess}), not the ones it was signed in with, and they are added to the participant's; a blocked user's
 * sign-in is dropped. The sign-in as it is now is kept with the request, for {@link UserAccess#currentSignIn}.
 * <p>
 * Only the API ({@code /api/}, but for signing in: see {@link SignInPaths}) and the WebSocket's handshake
 * ({@code /ws}) are authenticated so: the app's files need no login, and loading one need not read (and write back)
 * the HTTP session nor ask the database who is signed in.
 */
public class CampaignLoginFilter extends OncePerRequestFilter {

    private final SessionLogin logins;
    private final UserAccess users;
    private final SignedInRequests signedInRequests;
    private final VisitsEnded visitsEnded;
    private final SecurityContextHolderStrategy strategy = SecurityContextHolder.getContextHolderStrategy();

    public CampaignLoginFilter(SessionLogin logins, UserAccess users, SignedInRequests signedInRequests,
                               VisitsEnded visitsEnded) {
        this.logins = logins;
        this.users = users;
        this.signedInRequests = signedInRequests;
        this.visitsEnded = visitsEnded;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        boolean apiOrSocket = path.startsWith("/api/") || path.equals("/ws") || path.startsWith("/ws/");
        return !apiOrSocket || SignInPaths.contains(path);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication stored = strategy.getContext().getAuthentication();
        Optional<UserAccess.SignedIn> signedIn = users.signedIn(stored, request.getSession(false));
        UserAccess.keep(request, signedIn);
        Authentication signIn = signedIn.map(now -> withRoles((OAuth2AuthenticationToken) stored, now.role()))
                .orElse(null);
        Optional<SessionLogin.Kept> selected = logins.selected(request);
        ParticipantPrincipal principal = selected.flatMap(kept -> current(users, visitsEnded, kept, request))
                .orElse(null);
        // Checked again once the request's body has arrived, which may be long after this
        LetIn.keep(request, selected.orElse(null), principal);
        SecurityContext context = strategy.createEmptyContext();
        if (principal != null) {
            List<GrantedAuthority> authorities = new ArrayList<>();
            authorities.add(new SimpleGrantedAuthority("ROLE_" + principal.role().name()));
            if (signIn != null) {
                authorities.addAll(signIn.getAuthorities());
            }
            UsernamePasswordAuthenticationToken login =
                    UsernamePasswordAuthenticationToken.authenticated(principal, null, authorities);
            // Kept with it for what checks the login later without the browser's session: its WebSocket connection
            SessionLogin.Kept kept = selected.orElseThrow();
            login.setDetails(new LoginDetails(kept.keptWith(), sessionIdOf(request), kept.at(),
                    signedIn.map(UserAccess.SignedIn::user).map(AppUser::getId).orElse(null),
                    principal.visiting() ? signedIn.map(UserAccess.SignedIn::account).orElse(null) : null));
            context.setAuthentication(login);
        } else {
            context.setAuthentication(signIn);
        }
        strategy.setContext(context);
        HttpSession session = request.getSession(false);
        if (session == null || signedIn.isEmpty() && principal == null && !SessionLogin.holdsLogins(session)) {
            chain.doFilter(request, response);
            return;
        }
        // Under way until handled, so that signing this browser out meanwhile reaches it, whether it was let in with
        // the sign-in or with a campaign login of the session (see SignedInRequests), or holds only logins that let it
        // in nowhere now: those of campaigns in the trash, which it restores or deletes for good in their turn
        String sessionId = session.getId();
        SignedInRequests.Mark mark = signedInRequests.started(request, sessionId);
        try {
            chain.doFilter(request, response);
        } finally {
            signedInRequests.finished(sessionId, mark);
        }
    }

    /**
     * The login as its participant is now: with the role they have in the campaign now (so making someone GM, or no
     * longer GM, takes effect at once), or as a player when a GM entered as one. Empty when the participant is gone,
     * or is a user who is blocked or has been since the login was made, or the login is a superadmin's switch to the
     * campaign and no superadmin is signed in on the browser now, or somebody has signed in there since it was kept
     * ({@link VisitsEnded}).
     */
    static Optional<ParticipantPrincipal> current(UserAccess users, VisitsEnded visitsEnded, SessionLogin.Kept kept,
                                                  HttpServletRequest request) {
        ParticipantPrincipal stored = kept.login();
        if (stored.visiting() && (!users.superadmin(request)
                || visitsEnded.endedSince(sessionIdOf(request), kept.at()))) {
            return Optional.empty();
        }
        return users.activeParticipant(stored.participantId(), kept.keptWith())
                .map(participant -> new ParticipantPrincipal(participant.getId(), participant.getSessionId(),
                        stored.asPlayer() ? Role.PLAYER : participant.getRole(),
                        stored.asPlayer() && participant.getRole() == Role.GM, stored.visiting()));
    }

    /** The id of the request's HTTP session; null for none. */
    private static @Nullable String sessionIdOf(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        return session == null ? null : session.getId();
    }

    /** The sign-in with the roles its user has now ({@code role}), in place of those it was signed in with. */
    private static @NonNull Authentication withRoles(OAuth2AuthenticationToken token, Users.ServerRole role) {
        List<GrantedAuthority> authorities = new ArrayList<>(token.getAuthorities().stream()
                .filter(a -> !a.getAuthority().startsWith("ROLE_"))
                .toList());
        authorities.addAll(UserAccess.authoritiesOf(role));
        return new OAuth2AuthenticationToken(token.getPrincipal(), authorities,
                token.getAuthorizedClientRegistrationId());
    }
}
