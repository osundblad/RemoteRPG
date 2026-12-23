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
     * Requires the campaign's owner, acting as one of its game masters: the GM whose user ({@code actorUserId}, null
     * for a guest) owns it, signed in on the browser ({@code signedInUserId}, null for nobody), as for deleting it
     * ({@link #requireMayDelete}): the owner's campaign login alone, which the browser may still hold after somebody
     * else signed in there, is not enough. A superadmin's switch to the owner's place runs the campaign as them, as it
     * counts only while a superadmin is signed in. In a campaign nobody owns ({@code ownerUserId} null, made without
     * sign-in) every GM may.
     */
    public static void requireOwner(ParticipantPrincipal actor, UUID sessionId, @Nullable UUID ownerUserId,
                                    @Nullable UUID actorUserId, @Nullable UUID signedInUserId) {
        requireGm(actor, sessionId);
        if (ownerUserId != null && (!ownerUserId.equals(actorUserId)
                || !actor.visiting() && !ownerUserId.equals(signedInUserId))) {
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
     * Requires a server administrator, or the campaign's owner acting as one of its game masters (in a campaign nobody
     * owns, any of its GMs), to delete the campaign. {@code ownsOrRuns} tells whether a campaign login is that owner
     * or GM; it is asked only for a caller who is no administrator and has a campaign login. The owner
     * ({@code ownerUserId}, null for nobody) must be signed in on this browser ({@code user}), as on the home page.
     */
    public void requireMayDelete(Principal principal, Predicate<ParticipantPrincipal> ownsOrRuns, Optional<UUID> user,
                                 @Nullable UUID ownerUserId) {
        if (!serverAdmin(principal) && !(Principals.find(principal).map(ownsOrRuns::test).orElse(false)
                && (ownerUserId == null || user.map(ownerUserId::equals).orElse(false)))) {
            throw forbidden("Only the campaign's owner or an admin can delete it");
        }
    }

    /**
     * Whether a caller who may delete the campaign ({@link #requireMayDelete}) does so as an admin of the server, which
     * its owner cannot undo, rather than as its owner: {@code user}, the user signed in on this browser, is not
     * {@code ownerUserId}. An admin's campaign login does not make them the owner, as a superadmin may have switched to
     * the owner's place; in a campaign nobody owns, one of their own place as a GM does ({@code ownsOrRuns}).
     */
    public boolean deletesAsAdmin(Principal principal, Predicate<ParticipantPrincipal> ownsOrRuns,
                                  Optional<UUID> user, @Nullable UUID ownerUserId) {
        if (!serverAdmin(principal)) {
            return false;
        }
        return ownerUserId == null ? !Principals.find(principal).map(ownsOrRuns::test).orElse(false)
                : !user.map(ownerUserId::equals).orElse(false);
    }

    /**
     * Whether the caller may switch to the campaign or download it from the admin page: a superadmin, or its owner
     * ({@code user}, the user signed in on this browser, is {@code ownerUserId}). A campaign nobody owns is its own
     * GMs' ({@code login}, the caller's campaign login, is one of them); without the gate nobody signs in, so that is
     * every campaign.
     */
    public boolean canOpen(Principal principal, Optional<ParticipantPrincipal> login, Optional<UUID> user,
                           @Nullable UUID ownerUserId, UUID sessionId) {
        if (superadmin(principal)) {
            return true;
        }
        if (ownerUserId == null) {
            return login.map(actor -> isGmOf(actor, sessionId)).orElse(false);
        }
        return user.map(ownerUserId::equals).orElse(false);
    }

    /** Requires someone who may switch to the campaign or download it (see {@link #canOpen}). */
    public void requireCanOpen(Principal principal, Optional<ParticipantPrincipal> login, Optional<UUID> user,
                               UUID ownerUserId, UUID sessionId) {
        if (!canOpen(principal, login, user, ownerUserId, sessionId)) {
            throw forbidden("Only the campaign's owner or a superadmin can switch to it or download it");
        }
    }

    private static boolean has(Principal principal, String role) {
        return principal instanceof Authentication authentication && authentication.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_" + role));
    }

    private static @NonNull ResponseStatusException forbidden(String message) {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, message);
    }
}
