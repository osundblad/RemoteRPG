package se.eris.rrpg.remoterpg.web;

import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.dto.AuthStatus;
import se.eris.rrpg.remoterpg.security.CampaignLoginFilter;

/** Lets the SPA find out whether it must offer a Google sign-in before someone can run a game. */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final RrpgAuthProperties auth;

    public AuthController(RrpgAuthProperties auth) {
        this.auth = auth;
    }

    @GetMapping("/status")
    public AuthStatus status(Authentication authentication) {
        boolean loginRequired = auth.requireGoogleLogin();
        if (!loginRequired) {
            return new AuthStatus(false, true, null);
        }
        boolean canHost = authentication != null && CampaignLoginFilter.stillAllowed(authentication, auth)
                && authentication.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_" + RrpgAuthProperties.HOST_ROLE));
        String email = null;
        if (authentication instanceof OAuth2AuthenticationToken token) {
            Object claim = token.getPrincipal().getAttribute("email");
            email = claim == null ? null : claim.toString();
        }
        return new AuthStatus(true, canHost, email);
    }
}
