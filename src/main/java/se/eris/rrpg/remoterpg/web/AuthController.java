package se.eris.rrpg.remoterpg.web;

import java.util.UUID;
import org.jspecify.annotations.Nullable;
import org.springframework.web.bind.annotation.RequestParam;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.NonNull;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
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
import se.eris.rrpg.remoterpg.security.RemovedSignIns;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInClients;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.security.SignedInRequests;
import se.eris.rrpg.remoterpg.security.TelegramLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AppBuild;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.ArrayList;
import java.util.List;

/**
 * Lets the SPA find out whether it must offer signing in before someone can run a game, and how; and completes a
 * Telegram sign-in (Google and Discord sign in through Spring Security's OAuth2 login).
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final RrpgAuthProperties auth;
    private final UserAccess access;
    private final SignIns signIns;
    private final TelegramLogin telegram;
    private final SignInLinking linking;
    private final SessionLogin logins;
    private final ParticipantSockets sockets;
    private final SignInClients clients;
    private final Users users;
    private final AppBuild build;
    private final RemovedSignIns removedSignIns;
    private final SignedInRequests signedInRequests;
    private final SecurityContextRepository contexts = new HttpSessionSecurityContextRepository();

    public AuthController(RrpgAuthProperties auth, UserAccess access, SignIns signIns, TelegramLogin telegram,
                          SignInLinking linking, SessionLogin logins, ParticipantSockets sockets,
                          SignInClients clients, Users users, AppBuild build, SignedInRequests signedInRequests,
                          RemovedSignIns removedSignIns) {
        this.signedInRequests = signedInRequests;
        this.auth = auth;
        this.access = access;
        this.signIns = signIns;
        this.telegram = telegram;
        this.linking = linking;
        this.logins = logins;
        this.sockets = sockets;
        this.clients = clients;
        this.users = users;
        this.build = build;
        this.removedSignIns = removedSignIns;
    }

    /**
     * Worked out from the user as they are now, not as they were when they signed in. The sign-in is the one kept in
     * the HTTP session, as for every request here (see {@link UserAccess#signIn}). The build that runs goes only to an
     * approved user (see {@link AuthStatus}).
     */
    @GetMapping("/status")
    public @NonNull AuthStatus status(HttpServletRequest request) {
        if (!auth.requireSignIn()) {
            return new AuthStatus(false, true, null, null, List.of(), null, null, null, List.of(), null, null);
        }
        // Google's and Discord's as set up, either or both; then Telegram's
        List<String> providers = new ArrayList<>(clients.providers().stream().map(SignInProvider::name).toList());
        if (telegram.enabled()) {
            providers.add(SignInProvider.TELEGRAM.name());
        }
        UserAccess.SignedIn signedIn = access.currentSignIn(request).orElse(null);
        if (signedIn == null) {
            return new AuthStatus(true, false, null, null, providers, telegram.botId(), null, null, List.of(),
                    null, removedSignIns.of(request.getRequestedSessionId()).orElse(null));
        }
        Users.Account account = signedIn.account();
        AppUser user = signedIn.user();
        return new AuthStatus(true, signedIn.role().canHost(),
                account.email() != null ? account.email() : account.name(), signedIn.role().name(),
                providers, telegram.botId(), user == null ? null : user.getDisplayName(),
                user == null ? null : user.getId(),
                user == null ? List.of() : users.methodsOf(user.getId()),
                signedIn.role().canHost() ? build.version().orElse(null) : null, null);
    }

    /**
     * Starts a sign-in with Telegram on this browser: the nonce the page Telegram sends the user back to must post with
     * the result (see {@link TelegramLogin#start}).
     */
    @PostMapping("/telegram/start")
    public @NonNull TelegramStart startTelegram(HttpServletRequest request) {
        requireTelegram();
        return new TelegramStart(telegram.start(request.getSession()));
    }

    /**
     * Signs the browser in with what Telegram's login page gave (see {@link TelegramLogin}), posted by the page that
     * Telegram sends the user back to, with the nonce from {@link #startTelegram} on this browser. A user signed in on
     * the browser who asked for it ({@link #addNextSignIn}) gets Telegram as another way to sign in; otherwise it is an
     * account of its own. 401 when the sign-in was not started on this browser,
     * Telegram did not sign it or it is too old, 403 for a blocked user, 409 when it is not what was asked for: another
     * account's already ({@link SignIns#TAKEN}), or not the one to be signed in with once more
     * ({@link SignIns#DIFFERENT}), or one more than may be added in a day ({@link SignIns#OFTEN}).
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
        try {
            signIns.record(SignInProvider.TELEGRAM, token.getPrincipal(), request);
        } catch (OAuth2AuthenticationException refused) {
            throw switch (refused.getError().getErrorCode()) {
                // The browser stays signed in as it was: telegram-login.js says why, by the code
                case SignIns.TAKEN, SignIns.DIFFERENT, SignIns.OFTEN -> new ResponseStatusException(HttpStatus.CONFLICT,
                        refused.getError().getErrorCode());
                default -> new ResponseStatusException(HttpStatus.FORBIDDEN, refused.getMessage());
            };
        }
        // A new session, against session fixation and for whoever used the browser before, kept as long as a login, as
        // for Google's and Discord's sign-ins (see SecurityConfig)
        SessionLogin.prepareForSignIn(request);
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(token);
        contexts.saveContext(context, request, response);
    }

    /**
     * Makes the next sign-in on this browser another way to sign in to the account signed in now (see
     * {@link SignInLinking}): "Add ..." under "Ways to sign in..." on the home page calls it just before the sign-in
     * starts. With {@code again}, the id of one of the account's ways to sign in, the next sign-in must be that one,
     * once more, which lets it be removed. 401 when nobody is signed in.
     */
    @PostMapping("/link")
    public void addNextSignIn(@RequestParam(required = false) @Nullable UUID again, HttpServletRequest request) {
        if (!linking.request(request, again)) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Nobody is signed in on this browser");
        }
    }

    /**
     * Signs this browser out: the account signed in and every campaign it is logged in to (the HTTP session ends), and
     * the connections of those campaign logins close. The participants' other devices reconnect by themselves.
     */
    @PostMapping("/sign-out")
    public void signOut(HttpServletRequest request) {
        logins.toSignOut(request).forEach(login -> sockets.close(login.participantId(), ParticipantSockets.ROLE_CHANGED));
        HttpSession session = request.getSession(false);
        if (session != null) {
            // Its requests under way hold a copy of the session with the sign-in still in it
            signedInRequests.ended(session.getId());
            session.invalidate();
        }
        SecurityContextHolder.clearContext();
    }

    private void requireTelegram() {
        if (!auth.requireSignIn() || !telegram.enabled()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Telegram sign-in is not set up");
        }
    }
}
