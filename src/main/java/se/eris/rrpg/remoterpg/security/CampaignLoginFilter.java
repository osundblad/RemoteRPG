package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextHolderStrategy;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Authenticates a request as the campaign login it names (see {@link SessionLogin}), for this request only. A Google
 * sign-in kept in the HTTP session stays, and its authorities (the host role) are added to the participant's. A login
 * whose participant no longer exists (removed by the GM, or the campaign deleted) authenticates nothing, and a Google
 * sign-in whose email has been taken off the allowlist since is dropped, host role and all.
 */
public class CampaignLoginFilter extends OncePerRequestFilter {

    private final SessionLogin logins;
    private final ParticipantRepository participants;
    private final RrpgAuthProperties auth;
    private final SecurityContextHolderStrategy strategy = SecurityContextHolder.getContextHolderStrategy();

    public CampaignLoginFilter(SessionLogin logins, ParticipantRepository participants, RrpgAuthProperties auth) {
        this.logins = logins;
        this.participants = participants;
        this.auth = auth;
    }

    /**
     * Whether a Google sign-in is still allowed to host. The allowlist is checked at sign-in, but the sign-in is kept in
     * the HTTP session for hours, so a host taken off the list would otherwise keep the host role until it expires.
     */
    public static boolean stillAllowed(Authentication authentication, RrpgAuthProperties auth) {
        if (!(authentication instanceof OAuth2AuthenticationToken google)) {
            return true;
        }
        Object email = google.getPrincipal().getAttribute("email");
        return email != null && auth.allows(email.toString());
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return path.startsWith("/api/auth/") || path.startsWith("/oauth2/") || path.startsWith("/login/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication stored = strategy.getContext().getAuthentication();
        if (!stillAllowed(stored, auth)) {
            stored = null;
            strategy.setContext(strategy.createEmptyContext());
        }
        ParticipantPrincipal principal = logins.selected(request)
                .filter(p -> participants.existsById(p.participantId()))
                .orElse(null);
        if (principal != null) {
            List<GrantedAuthority> authorities = new ArrayList<>();
            authorities.add(new SimpleGrantedAuthority("ROLE_" + principal.role().name()));
            if (stored != null && !(stored instanceof AnonymousAuthenticationToken)
                    && !(stored.getPrincipal() instanceof ParticipantPrincipal)) {
                authorities.addAll(stored.getAuthorities());
            }
            SecurityContext context = strategy.createEmptyContext();
            context.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(principal, null, authorities));
            strategy.setContext(context);
        }
        chain.doFilter(request, response);
    }
}
