package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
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
 * A sign-in (Google, Discord or Telegram) kept in the HTTP session gets the roles its user has now (see {@link UserAccess}), not the ones it
 * was signed in with, and they are added to the participant's; a blocked user's sign-in is dropped.
 */
public class CampaignLoginFilter extends OncePerRequestFilter {

    private final SessionLogin logins;
    private final ParticipantRepository participants;
    private final UserAccess users;
    private final SecurityContextHolderStrategy strategy = SecurityContextHolder.getContextHolderStrategy();

    public CampaignLoginFilter(SessionLogin logins, ParticipantRepository participants, UserAccess users) {
        this.logins = logins;
        this.participants = participants;
        this.users = users;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return path.startsWith("/api/auth/") || path.startsWith("/oauth2/") || path.startsWith("/login/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication signIn = currentSignIn(strategy.getContext().getAuthentication());
        ParticipantPrincipal principal = logins.selected(request).flatMap(this::current).orElse(null);
        SecurityContext context = strategy.createEmptyContext();
        if (principal != null) {
            List<GrantedAuthority> authorities = new ArrayList<>();
            authorities.add(new SimpleGrantedAuthority("ROLE_" + principal.role().name()));
            if (signIn != null) {
                authorities.addAll(signIn.getAuthorities());
            }
            context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(principal, null, authorities));
        } else {
            context.setAuthentication(signIn);
        }
        strategy.setContext(context);
        chain.doFilter(request, response);
    }

    /**
     * The login as its participant is now: with the role they have in the campaign now (so making someone GM, or no
     * longer GM, takes effect at once), or as a player when a GM entered as one. Empty when the participant is gone,
     * or is a user who has been blocked.
     */
    private Optional<ParticipantPrincipal> current(ParticipantPrincipal stored) {
        return participants.findById(stored.participantId())
                .filter(participant -> participant.getUserId() == null || !users.isBlocked(participant.getUserId()))
                .map(participant -> new ParticipantPrincipal(participant.getId(), participant.getSessionId(),
                        stored.asPlayer() ? Role.PLAYER : participant.getRole(),
                        stored.asPlayer() && participant.getRole() == Role.GM));
    }

    /**
     * The sign-in with the roles its user has now, in place of those it was signed in with; null when there is
     * none, or its user is blocked.
     */
    private Authentication currentSignIn(Authentication stored) {
        if (!(stored instanceof OAuth2AuthenticationToken token)) {
            return null;
        }
        Users.ServerRole role = users.roleOf(token).orElse(Users.ServerRole.BLOCKED);
        if (role == Users.ServerRole.BLOCKED) {
            return null;
        }
        List<GrantedAuthority> authorities = new ArrayList<>(token.getAuthorities().stream()
                .filter(a -> !a.getAuthority().startsWith("ROLE_"))
                .toList());
        authorities.addAll(UserAccess.authoritiesOf(role));
        return new OAuth2AuthenticationToken(token.getPrincipal(), authorities,
                token.getAuthorizedClientRegistrationId());
    }
}
