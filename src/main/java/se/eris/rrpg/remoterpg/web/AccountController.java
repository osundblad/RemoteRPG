package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

/**
 * The signed-in user's own account: what deleting it would take with it, and deleting it (see
 * {@link AccountDeletion}), from the home page.
 */
@RestController
@RequestMapping("/api/me/account")
public class AccountController {

    private final UserAccess access;
    private final AccountDeletion deletion;
    private final SessionLogin logins;
    private final BoardEventPublisher publisher;
    private final ParticipantSockets sockets;

    public AccountController(UserAccess access, AccountDeletion deletion, SessionLogin logins,
                             BoardEventPublisher publisher, ParticipantSockets sockets) {
        this.access = access;
        this.deletion = deletion;
        this.logins = logins;
        this.publisher = publisher;
        this.sockets = sockets;
    }

    /** What deleting the account would take with it, for the dialog that asks to confirm it. */
    @GetMapping
    public AccountDeletionPreview deletion(HttpServletRequest request) {
        Users.Actor me = me(request);
        return deletion.preview(me, me.userId(), true);
    }

    /**
     * Deletes the account and what belongs to it, and signs this browser out of it and of every campaign it is logged
     * in to, as signing out does; every other browser signed in to it is signed out too. Superadmins cannot (they are
     * named in the configuration). {@code shared}: what becomes of the campaigns others are in too; needed when there
     * are any.
     */
    @DeleteMapping
    public void delete(@RequestParam(required = false) @Nullable SharedCampaigns shared, HttpServletRequest request) {
        Users.Actor me = me(request);
        deletion.delete(me, me.userId(), true, shared, publisher::publish, publisher::publishSheet,
                sockets::closeUser, sockets::close);
        logins.toSignOut(request).forEach(login -> sockets.close(login.participantId(), ParticipantSockets.ROLE_CHANGED));
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        SecurityContextHolder.clearContext();
    }

    /** The signed-in user, with what they may do now; 401 when nobody (or a blocked user) is signed in. */
    private Users.@NonNull Actor me(HttpServletRequest request) {
        return access.currentSignIn(request)
                .filter(signedIn -> signedIn.user() != null)
                .map(signedIn -> new Users.Actor(signedIn.role(), signedIn.user().getId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first"));
    }
}
