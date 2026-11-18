package se.eris.rrpg.remoterpg.web;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.dto.AuthStatus;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;

/** Lets the SPA find out whether it must offer a Google sign-in before someone can run a game. */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final RrpgAuthProperties auth;
    private final UserAccess users;

    public AuthController(RrpgAuthProperties auth, UserAccess users) {
        this.auth = auth;
        this.users = users;
    }

    /** Worked out from the user as they are now, not as they were when they signed in. */
    @GetMapping("/status")
    public AuthStatus status(Authentication authentication) {
        if (!auth.requireGoogleLogin()) {
            return new AuthStatus(false, true, null, null);
        }
        Users.ServerRole role = users.roleOf(authentication)
                .filter(r -> r != Users.ServerRole.BLOCKED)
                .orElse(null);
        String email = role == null ? null : UserAccess.accountOf(authentication)
                .map(Users.GoogleAccount::email).orElse(null);
        return new AuthStatus(true, role != null && role.canHost(), email, role == null ? null : role.name());
    }
}
