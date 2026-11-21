package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.dto.AuthStatus;
import se.eris.rrpg.remoterpg.dto.TelegramSignIn;
import se.eris.rrpg.remoterpg.dto.TelegramStart;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.TelegramLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Lets the SPA find out whether it must offer signing in before someone can run a game, and how; and completes a
 * Telegram sign-in (Google and Discord sign in through Spring Security's OAuth2 login).
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    /** Discord's client id while Discord is not set up: Spring needs one, but nobody can sign in with it. */
    static final String UNSET = "unset";

    private final RrpgAuthProperties auth;
    private final UserAccess access;
    private final Users users;
    private final TelegramLogin telegram;
    private final SignInLinking linking;
    private final SessionLogin logins;
    private final ParticipantSockets sockets;
    private final boolean discord;
    private final SecurityContextRepository contexts = new HttpSessionSecurityContextRepository();

    public AuthController(RrpgAuthProperties auth, UserAccess access, Users users, TelegramLogin telegram,
                          SignInLinking linking, SessionLogin logins, ParticipantSockets sockets,
                          @Value("${spring.security.oauth2.client.registration.discord.client-id:}")
                          String discordClientId) {
        this.auth = auth;
        this.access = access;
        this.users = users;
        this.telegram = telegram;
        this.linking = linking;
        this.logins = logins;
        this.sockets = sockets;
        this.discord = !discordClientId.isBlank() && !discordClientId.equals(UNSET);
    }

    /** Worked out from the user as they are now, not as they were when they signed in. */
    @GetMapping("/status")
    public AuthStatus status(Authentication authentication) {
        if (!auth.requireGoogleLogin()) {
            return new AuthStatus(false, true, null, null, List.of(), null, null, null);
        }
        List<String> providers = new ArrayList<>(List.of(SignInProvider.GOOGLE.name()));
        if (discord) {
            providers.add(SignInProvider.DISCORD.name());
        }
        if (telegram.enabled()) {
            providers.add(SignInProvider.TELEGRAM.name());
        }
        Users.ServerRole role = access.roleOf(authentication)
                .filter(r -> r != Users.ServerRole.BLOCKED)
                .orElse(null);
        String shown = role == null ? null : UserAccess.accountOf(authentication)
                .map(account -> account.email() != null ? account.email() : account.name())
                .orElse(null);
        AppUser user = role == null ? null : UserAccess.accountOf(authentication)
                .flatMap(users::userOf)
                .orElse(null);
        return new AuthStatus(true, role != null && role.canHost(), shown, role == null ? null : role.name(),
                providers, telegram.botId(), user == null ? null : user.getDisplayName(),
                user == null ? null : user.getId());
    }

    /**
     * Starts a sign-in with Telegram on this browser: the nonce the page Telegram sends the user back to must post with
     * the result (see {@link TelegramLogin#start}).
     */
    @PostMapping("/telegram/start")
    public TelegramStart startTelegram(HttpServletRequest request) {
        requireTelegram();
        return new TelegramStart(telegram.start(request.getSession()));
    }

    /**
     * Signs the browser in with what Telegram's login page gave (see {@link TelegramLogin}), posted by the page that
     * Telegram sends the user back to, with the nonce from {@link #startTelegram} on this browser. A user signed in on
     * the browser who asked for it ({@link #addNextSignIn}) gets Telegram as another way to sign in; otherwise it is an
     * account of its own. 401 when the sign-in was not started on this browser,
     * Telegram did not sign it or it is too old, 403 for a blocked user.
     */
    @PostMapping("/telegram")
    public void telegram(@RequestBody TelegramSignIn body, HttpServletRequest request,
                         HttpServletResponse response) {
        requireTelegram();
        OAuth2AuthenticationToken token;
        try {
            telegram.requireStarted(request.getSession(false), body.nonce());
            token = telegram.verify(body.result());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, e.getMessage());
        }
        Users.Account account = UserAccess.accountOf(token).orElseThrow();
        Users.ServerRole role = users.signedIn(account, linking.target(request).orElse(null));
        if (role == Users.ServerRole.BLOCKED) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This account is blocked");
        }
        if (request.getSession(false) != null) {
            request.changeSessionId(); // prevent session fixation, as Spring Security does for its own logins
        }
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(token);
        contexts.saveContext(context, request, response);
    }

    /**
     * Makes the next sign-in on this browser another way to sign in to the account signed in now (see
     * {@link SignInLinking}): "Also sign in with ..." on the home page calls it just before the sign-in starts. 401
     * when nobody is signed in.
     */
    @PostMapping("/link")
    public void addNextSignIn(HttpServletRequest request) {
        if (!linking.request(request)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Nobody is signed in on this browser");
        }
    }

    /**
     * Signs this browser out: the account signed in and every campaign it is logged in to (the HTTP session ends), and
     * the connections of those campaign logins close. The participants' other devices reconnect by themselves.
     */
    @PostMapping("/sign-out")
    public void signOut(HttpServletRequest request) {
        logins.all(request).forEach(login -> sockets.close(login.participantId(), ParticipantSockets.ROLE_CHANGED));
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        SecurityContextHolder.clearContext();
    }

    private void requireTelegram() {
        if (!auth.requireGoogleLogin() || !telegram.enabled()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Telegram sign-in is not set up");
        }
    }
}
