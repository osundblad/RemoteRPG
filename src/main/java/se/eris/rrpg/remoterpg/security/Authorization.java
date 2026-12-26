package se.eris.rrpg.remoterpg.security;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.service.Users;

import java.security.Principal;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * Who may do what (see AccessControl.md), in one place: the server's roles (admins, superadmins, approved users who
 * may host), and in a campaign its members, its game masters and its owner. Services and controllers ask here, always
 * giving who is asking; nothing decides access by itself elsewhere. The URL rules in SecurityConfig only say who must
 * be signed in for a path; the board's rules about maps and tokens (BoardAccess) build on the campaign checks here.
 * <p>
 * The server's roles come from what the request was authenticated with: the caller's sign-in (Google, Discord,
 * Telegram) gives their role, and with the hosting gate off nobody signs in, so nobody has one. A campaign's roles
 * come from the caller's campaign login, the {@link ParticipantPrincipal} (the actor).
 */
@Component
public class Authorization {

    private final RrpgAuthProperties auth;

    public Authorization(RrpgAuthProperties auth) {
        this.auth = auth;
    }

    // ---- the server's roles ----

    /** Whether the caller may manage every campaign of the server and its users: an admin or superadmin. */
    public boolean serverAdmin(Principal principal) {
        return auth.requireSignIn() && has(principal, RrpgAuthProperties.ADMIN_ROLE);
    }

    /** Whether the caller is a superadmin; without the gate nobody signs in, so nobody is one. */
    public boolean superadmin(Principal principal) {
        return auth.requireSignIn() && has(principal, RrpgAuthProperties.SUPERADMIN_ROLE);
    }

    /**
     * Whether the caller may create (or import) campaigns, and download several library pictures at once: anyone
     * without the gate, else an approved user.
     */
    public boolean mayHost(Principal principal) {
        return !auth.requireSignIn() || has(principal, RrpgAuthProperties.HOST_ROLE);
    }

    /**
     * Whether the caller may change the image library (upload, label, delete): a server admin; without the gate, where
     * nobody signs in, any game master (players browse it only).
     */
    public boolean libraryEditor(Principal principal) {
        return auth.requireSignIn()
                ? has(principal, RrpgAuthProperties.ADMIN_ROLE)
                : has(principal, "GM") || has(principal, RrpgAuthProperties.ADMIN_ROLE);
    }

    /**
     * The caller's role among the server's administrators, for managing users: superadmin, admin, or null for anyone
     * else.
     */
    public Users.@Nullable ServerRole administratorRole(Principal principal) {
        return has(principal, RrpgAuthProperties.SUPERADMIN_ROLE) ? Users.ServerRole.SUPERADMIN
                : has(principal, RrpgAuthProperties.ADMIN_ROLE) ? Users.ServerRole.ADMIN
                : null;
    }

    /** Requires a server administrator, e.g. to give a campaign to another owner. */
    public void requireServerAdmin(Principal principal) {
        if (!serverAdmin(principal)) {
            throw forbidden("Only an admin can do that");
        }
    }

    /** Requires a superadmin, e.g. for the server's backups. */
    public void requireSuperadmin(Principal principal) {
        if (!superadmin(principal)) {
            throw forbidden("Only a superadmin can do that");
        }
    }

    /** Requires someone who may create campaigns, e.g. to import one. */
    public void requireHost(Principal principal) {
        if (!mayHost(principal)) {
            throw forbidden("Only an approved signed-in user may do that");
        }
    }

    /** Requires someone who may change the image library. */
    public void requireLibraryEditor(Principal principal) {
        if (!libraryEditor(principal)) {
            throw forbidden("Only an admin may change the image library");
        }
    }

    /** Requires an admin or superadmin to manage users; {@code role} is the one {@link #administratorRole} gave. */
    public static void requireUserAdmin(Users.ServerRole role) {
        if (role == null || !role.isAdmin()) {
            throw forbidden("Only an admin can do that");
        }
    }

    // ---- a campaign's members, game masters and owner ----

    /** Requires a member of the campaign: someone whose campaign login is in it. */
    public static void requireMember(ParticipantPrincipal actor, UUID sessionId) {
        if (!actor.sessionId().equals(sessionId)) {
            throw forbidden("Not a participant of this session");
        }
    }

    /** Requires a game master of the campaign. */
    public static void requireGm(ParticipantPrincipal actor, UUID sessionId) {
        requireMember(actor, sessionId);
        requireGm(actor);
    }

    /**
     * Requires a game master of the campaign, refusing anyone else (a player, or a login of another campaign) with
     * {@code refusal}.
     */
    public static void requireGm(ParticipantPrincipal actor, UUID sessionId, String refusal) {
        if (!isGmOf(actor, sessionId)) {
            throw forbidden(refusal);
        }
    }

    /** Whether the login ({@code actor}, null for none) is a game master of the campaign. */
    public static boolean isGmOf(@Nullable ParticipantPrincipal actor, UUID sessionId) {
        return actor != null && actor.isGm() && actor.sessionId().equals(sessionId);
    }

    /** Requires a game master, without limiting the operation to that game master's current session. */
    public static void requireGm(ParticipantPrincipal actor) {
        if (!actor.isGm()) {
            throw forbidden("Only the game master can do that");
        }
    }

    /**
     * Whether the game masters of a campaign do what its owner does: only when nobody owns it ({@code ownerUserId}
     * null) on a server without the gate, where nobody can. Where people sign in, a campaign without an owner is one
     * whose owner left, and the server's admins do that.
     */
    public boolean gmsOwn(@Nullable UUID ownerUserId) {
        return ownerUserId == null && !auth.requireSignIn();
    }

    /**
     * Requires the campaign's owner, acting as one of its game masters: the GM whose user ({@code actorUserId}, null
     * for a guest) owns it, signed in on the browser ({@code signedInUserId}, null for nobody), as for deleting it
     * ({@link #requireMayDelete}): the owner's campaign login alone, which the browser may still hold after somebody
     * else signed in there, is not enough. A superadmin's switch to the owner's place runs the campaign as them, as it
     * counts only while a superadmin is signed in. In a campaign nobody owns ({@code ownerUserId} null) every GM may
     * without the gate, and nobody with it ({@link #gmsOwn}).
     */
    public void requireOwner(ParticipantPrincipal actor, UUID sessionId, @Nullable UUID ownerUserId,
                                    @Nullable UUID actorUserId, @Nullable UUID signedInUserId) {
        requireGm(actor, sessionId);
        if (gmsOwn(ownerUserId)) {
            return;
        }
        if (ownerUserId == null) {
            throw forbidden("The campaign has no owner now: an admin of this server can make somebody its owner");
        }
        if (!ownerUserId.equals(actorUserId) || !actor.visiting() && !ownerUserId.equals(signedInUserId)) {
            throw forbidden("Only the campaign's owner can do that");
        }
    }

    /**
     * Requires a server administrator, or a game master of this campaign; {@code actor} is the caller's campaign login,
     * or null when they have none (an admin signed in, in no campaign).
     */
    public void requireAdminOf(Principal principal, ParticipantPrincipal actor, UUID sessionId) {
        if (!administers(principal, actor, sessionId)) {
            throw forbidden("Only an admin may manage other campaigns");
        }
    }

    /**
     * Whether the caller manages the campaign on the admin page: a server administrator every campaign, a game master
     * their own; {@code actor} is the caller's campaign login, or null when they have none.
     */
    public boolean administers(Principal principal, ParticipantPrincipal actor, UUID sessionId) {
        return serverAdmin(principal) || isGmOf(actor, sessionId);
    }

    /**
     * Which campaigns the caller manages on the admin page, by id (see {@link #administers}): every one for a server
     * administrator, who need not be in a campaign; their own for a game master; none for a player. 401 for anybody
     * else without a campaign login.
     */
    public Predicate<UUID> managedBy(Principal principal) {
        if (serverAdmin(principal)) {
            return _ -> true;
        }
        ParticipantPrincipal actor = Principals.from(principal);
        return sessionId -> isGmOf(actor, sessionId);
    }

    /**
     * Requires a server administrator, or the campaign's owner acting as one of its game masters (without the gate, any
     * GM of a campaign nobody owns, see {@link #gmsOwn}), to delete the campaign. {@code ownsOrRuns} tells whether a
     * campaign login is that owner or GM; it is asked only for a caller who is no administrator and has a campaign
     * login. The owner ({@code ownerUserId}, null for nobody) must be signed in on this browser ({@code user}), as on
     * the home page, and approved ({@link #mayHost}).
     */
    public void requireMayDelete(Principal principal, Predicate<ParticipantPrincipal> ownsOrRuns, Optional<UUID> user,
                                 @Nullable UUID ownerUserId) {
        if (serverAdmin(principal)) {
            return;
        }
        if (!(Principals.find(principal).map(ownsOrRuns::test).orElse(false)
                && (gmsOwn(ownerUserId)
                || ownerUserId != null && user.map(ownerUserId::equals).orElse(false)))) {
            throw forbidden("Only the campaign's owner or an admin can delete it");
        }
        if (!mayHost(principal)) {
            throw waitsForApproval("delete the campaign");
        }
    }

    /**
     * Whether a caller who may delete the campaign ({@link #requireMayDelete}) does so as an admin of the server, which
     * its owner cannot undo, rather than as its owner: {@code user}, the user signed in on this browser, is not
     * {@code ownerUserId}. An admin's campaign login does not make them the owner, as a superadmin may have switched to
     * the owner's place. A campaign nobody owns is the admins' to delete, whoever of them runs it.
     */
    public boolean deletesAsAdmin(Principal principal, Optional<UUID> user, @Nullable UUID ownerUserId) {
        return serverAdmin(principal)
                && (ownerUserId == null || !user.map(ownerUserId::equals).orElse(false));
    }

    /**
     * Whether the caller may switch to the campaign from the admin page: a superadmin, or its owner ({@code user}, the
     * user signed in on this browser, is {@code ownerUserId}) while they are approved ({@link #mayHost}): one an admin
     * has set back to pending does not until they are approved again. Without the gate a campaign nobody owns, which is
     * every campaign there, is its own GMs' ({@code login}, the caller's campaign login, is one of them).
     */
    public boolean canOpen(Principal principal, Optional<ParticipantPrincipal> login, Optional<UUID> user,
                           @Nullable UUID ownerUserId, UUID sessionId) {
        return superadmin(principal)
                || mayHost(principal) && isTheirs(login, user, ownerUserId, sessionId);
    }

    /**
     * Whether the campaign is the caller's: the user signed in on this browser owns it, or, without the gate, nobody
     * does and their campaign login is one of its GMs.
     */
    private boolean isTheirs(Optional<ParticipantPrincipal> login, Optional<UUID> user, @Nullable UUID ownerUserId,
                             UUID sessionId) {
        return ownerUserId == null
                ? gmsOwn(null) && login.map(actor -> isGmOf(actor, sessionId)).orElse(false)
                : user.map(ownerUserId::equals).orElse(false);
    }

    /**
     * Whether the caller may download the campaign from the admin page: a superadmin, its owner (approved or not, as
     * from the home page) or, without the gate, its GMs; and any admin one without an owner, to look at before giving
     * it to somebody or deleting it.
     */
    public boolean canDownload(Principal principal, Optional<ParticipantPrincipal> login, Optional<UUID> user,
                               @Nullable UUID ownerUserId, UUID sessionId) {
        return superadmin(principal) || ownerUserId == null && serverAdmin(principal)
                || isTheirs(login, user, ownerUserId, sessionId);
    }

    /** Requires someone who may download the campaign (see {@link #canDownload}). */
    public void requireCanDownload(Principal principal, Optional<ParticipantPrincipal> login, Optional<UUID> user,
                                   @Nullable UUID ownerUserId, UUID sessionId) {
        if (!canDownload(principal, login, user, ownerUserId, sessionId)) {
            throw forbidden("Only the campaign's owner or a superadmin can download it");
        }
    }

    /**
     * Requires someone who may switch to the campaign (see {@link #canOpen}). Its owner who is not approved now is told
     * what they wait for, rather than that they are not its owner.
     */
    public void requireCanOpen(Principal principal, Optional<ParticipantPrincipal> login, Optional<UUID> user,
                               UUID ownerUserId, UUID sessionId) {
        if (!canOpen(principal, login, user, ownerUserId, sessionId)) {
            throw isTheirs(login, user, ownerUserId, sessionId) ? waitsForApproval("switch to the campaign")
                    : forbidden("Only the campaign's owner or a superadmin can switch to it");
        }
    }

    /** What a campaign's owner whose account waits for approval is told when they may not do {@code what} yet. */
    public static ResponseStatusException waitsForApproval(String what) {
        return forbidden("Your account waits for an admin's approval: you can " + what + " once it is approved");
    }

    private static boolean has(Principal principal, String role) {
        return principal instanceof Authentication authentication && authentication.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_" + role));
    }

    private static @NonNull ResponseStatusException forbidden(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }
}
