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
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Authenticates a request as the campaign login it names (see {@link SessionLogin}), for this request only. A Google
 * sign-in kept in the HTTP session stays, and its authorities (the host role) are added to the participant's.
 */
public class CampaignLoginFilter extends OncePerRequestFilter {

    private final SessionLogin logins;
    private final SecurityContextHolderStrategy strategy = SecurityContextHolder.getContextHolderStrategy();

    public CampaignLoginFilter(SessionLogin logins) {
        this.logins = logins;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return path.startsWith("/api/auth/") || path.startsWith("/oauth2/") || path.startsWith("/login/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        ParticipantPrincipal principal = logins.selected(request).orElse(null);
        if (principal != null) {
            Authentication stored = strategy.getContext().getAuthentication();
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
