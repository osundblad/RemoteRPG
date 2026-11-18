package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;

import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * The people who sign in with Google, and what each may do on the server (see AccessControl.md). The role is worked
 * out afresh on every request from the database and the configuration, so approving, blocking or making someone admin
 * takes effect at once.
 */
@Service
@Transactional
public class Users {

    /** What a signed-in person may do on the server, from least to most. */
    public enum ServerRole {
        /** Blocked: treated as not signed in. */
        BLOCKED,
        /** Waiting for approval: may play, not create campaigns. */
        PENDING,
        /** Approved: may create campaigns. */
        USER,
        /** Administers the users and every campaign. */
        ADMIN,
        /** Named in configuration: everything an admin can, and makes admins. */
        SUPERADMIN;

        public boolean canHost() {
            return compareTo(USER) >= 0;
        }

        public boolean isAdmin() {
            return compareTo(ADMIN) >= 0;
        }
    }

    /** Who changes users on the admin page: their role, and their own user id (null if they have none). */
    public record Actor(ServerRole role, UUID userId) {
    }

    /** A Google account as the sign-in gives it. */
    public record GoogleAccount(String sub, String email, boolean emailVerified, String name) {
    }

    private final AppUserRepository users;
    private final GameSessionRepository campaigns;
    private final RrpgAuthProperties auth;

    public Users(AppUserRepository users, GameSessionRepository campaigns, RrpgAuthProperties auth) {
        this.users = users;
        this.campaigns = campaigns;
        this.auth = auth;
    }

    /**
     * Records a sign-in: a new user starts as pending (a superadmin as approved); a known one keeps their status, with
     * the email and name Google gives now. The first superadmin is given the campaigns that have no owner (those from
     * before user accounts). Returns their role.
     */
    public ServerRole signedIn(GoogleAccount account) {
        AppUser user = users.findByGoogleSub(account.sub())
                .orElseGet(() -> new AppUser(account.sub(), normalized(account.email()), account.name()));
        user.setEmail(normalized(account.email()));
        user.setName(account.name());
        user.setLastSignedInAt(Instant.now());
        if (isSuperadmin(account)) {
            user.setStatus(UserStatus.APPROVED);
        }
        // Written now: the bulk update below refers to the user, and runs straight in the database.
        users.saveAndFlush(user);
        if (isSuperadmin(account) && auth.isFirstSuperadmin(account.email())) {
            campaigns.assignOwnerless(user.getId());
        }
        return roleOf(account);
    }

    /** Every user, those waiting for approval first, then by email; for admins (see AccessControl.md). */
    @Transactional(readOnly = true)
    public List<AdminUserDto> list(Actor actor) {
        requireAdmin(actor);
        return users.findAll().stream()
                .sorted(Comparator.comparing((AppUser user) -> user.getStatus() != UserStatus.PENDING)
                        .thenComparing(AppUser::getEmail))
                .map(this::dto)
                .toList();
    }

    /**
     * Changes a user's status or admin flag (see AccessControl.md). Admins approve, block and unblock users; only a
     * superadmin changes an admin, or makes or unmakes admins. Nobody changes a superadmin (they are named in the
     * configuration) or themselves, so nobody can lock themselves out. Takes effect on the user's next request.
     */
    public AdminUserDto update(Actor actor, UUID userId, UpdateUserRequest request) {
        requireAdmin(actor);
        AppUser user = users.findById(userId).orElseThrow(() -> Errors.notFound("No such user"));
        if (auth.isSuperadmin(user.getEmail())) {
            throw Errors.badRequest("Superadmins are set in the configuration, not here");
        }
        if (userId.equals(actor.userId())) {
            throw Errors.badRequest("You cannot change your own account");
        }
        boolean superadmin = actor.role() == ServerRole.SUPERADMIN;
        if (user.isAdmin() && !superadmin) {
            throw Errors.forbidden("Only a superadmin can change an admin");
        }
        if (request.admin() != null && request.admin() != user.isAdmin() && !superadmin) {
            throw Errors.forbidden("Only a superadmin can make or unmake admins");
        }
        if (request.status() != null) {
            user.setStatus(request.status());
        }
        if (request.admin() != null) {
            if (request.admin() && user.getStatus() != UserStatus.APPROVED) {
                throw Errors.badRequest("Only an approved user can be an admin");
            }
            user.setAdmin(request.admin());
        }
        if (user.getStatus() != UserStatus.APPROVED) {
            user.setAdmin(false); // an admin who is blocked or unapproved is no admin
        }
        return dto(users.save(user));
    }

    /** The approved user with the email (as Google last gave it); 404 when there is none. */
    @Transactional(readOnly = true)
    public AppUser approvedUserWithEmail(String email) {
        return users.findByEmailOrderByLastSignedInAtDesc(normalized(email)).stream()
                .filter(user -> user.getStatus() == UserStatus.APPROVED || auth.isSuperadmin(user.getEmail()))
                .findFirst()
                .orElseThrow(() -> Errors.notFound("No approved user with that email"));
    }

    /** The emails of the users, by id, for showing who owns what. */
    @Transactional(readOnly = true)
    public Map<UUID, String> emailsOf(Collection<UUID> userIds) {
        return users.findAllById(userIds).stream().collect(Collectors.toMap(AppUser::getId, AppUser::getEmail));
    }

    private static void requireAdmin(Actor actor) {
        if (actor == null || actor.role() == null || !actor.role().isAdmin()) {
            throw Errors.forbidden("Only an admin can do that");
        }
    }

    private AdminUserDto dto(AppUser user) {
        return new AdminUserDto(user.getId(), user.getEmail(), user.getName(), user.getStatus(), user.isAdmin(),
                auth.isSuperadmin(user.getEmail()), user.getCreatedAt(), user.getLastSignedInAt());
    }

    /**
     * Whether the user is blocked now; a superadmin from the configuration never is. Their campaign logins stop
     * working at once (see AccessControl.md).
     */
    @Transactional(readOnly = true)
    public boolean isBlocked(UUID userId) {
        return users.findById(userId)
                .map(user -> user.getStatus() == UserStatus.BLOCKED && !auth.isSuperadmin(user.getEmail()))
                .orElse(false);
    }

    /** The user of the account, unless they have never signed in or are blocked. */
    @Transactional(readOnly = true)
    public Optional<AppUser> userOf(GoogleAccount account) {
        if (roleOf(account) == ServerRole.BLOCKED) {
            return Optional.empty();
        }
        return users.findByGoogleSub(account.sub());
    }

    /** What the account may do now; PENDING for an account that has not signed in yet (and is no superadmin). */
    @Transactional(readOnly = true)
    public ServerRole roleOf(GoogleAccount account) {
        if (isSuperadmin(account)) {
            return ServerRole.SUPERADMIN;
        }
        return users.findByGoogleSub(account.sub())
                .map(user -> switch (user.getStatus()) {
                    case BLOCKED -> ServerRole.BLOCKED;
                    case PENDING -> ServerRole.PENDING;
                    case APPROVED -> user.isAdmin() ? ServerRole.ADMIN : ServerRole.USER;
                })
                .orElse(ServerRole.PENDING);
    }

    /**
     * Whether the account is a superadmin's: its email is in the configuration, and Google has verified that the
     * account holds that email (so nobody can claim a superadmin's address).
     */
    private boolean isSuperadmin(GoogleAccount account) {
        return account.emailVerified() && auth.isSuperadmin(account.email());
    }

    private static String normalized(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }
}
