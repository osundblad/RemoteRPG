package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.time.Instant;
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

    /**
     * A sign-in as the provider gives it: the provider's own id for the account ({@code subject}), the email and
     * whether the provider verified it (Telegram gives none), and the name.
     */
    public record Account(SignInProvider provider, String subject, String email, boolean emailVerified, String name) {

        /** A Google sign-in. */
        public static Account google(String sub, String email, boolean emailVerified, String name) {
            return new Account(SignInProvider.GOOGLE, sub, email, emailVerified, name);
        }
    }

    private final AppUserRepository users;
    private final UserIdentityRepository identities;
    private final GameSessionRepository campaigns;
    private final RrpgAuthProperties auth;

    public Users(AppUserRepository users, UserIdentityRepository identities, GameSessionRepository campaigns,
                 RrpgAuthProperties auth) {
        this.users = users;
        this.identities = identities;
        this.campaigns = campaigns;
        this.auth = auth;
    }

    /** {@link #signedIn(Account, UUID)} with nobody signed in on the browser yet. */
    public ServerRole signedIn(Account account) {
        return signedIn(account, null);
    }

    /**
     * Records a sign-in (see AccessControl.md). An account signed in with before is its user's. A new one becomes a
     * way to sign in for: the user with the same verified email (so Google and Discord with one address are one
     * person), else the user already signed in on this browser ({@code signedInUserId}), else a new user, pending
     * until an admin approves them (a superadmin is approved at once). The first superadmin is given the campaigns
     * that have no owner (those from before user accounts). Returns their role.
     */
    public ServerRole signedIn(Account account, UUID signedInUserId) {
        String email = normalized(account.email());
        boolean verified = account.emailVerified() && email != null;
        UserIdentity identity = identities.findByProviderAndSubject(account.provider(), account.subject())
                .orElseGet(() -> new UserIdentity(userFor(email, verified, account.name(), signedInUserId).getId(),
                        account.provider(), account.subject()));
        identity.setEmail(email);
        identity.setEmailVerified(verified);
        identity.setName(account.name());
        identities.save(identity);

        AppUser user = users.findById(identity.getUserId()).orElseThrow();
        if (verified) {
            user.setEmail(email); // only an email a provider verified is the user's
        }
        if (account.name() != null && !account.name().isBlank()) {
            user.setName(account.name());
        }
        user.setLastSignedInAt(Instant.now());
        boolean superadmin = isSuperadmin(account) || auth.isSuperadmin(user.getEmail());
        if (superadmin) {
            user.setStatus(UserStatus.APPROVED);
        }
        // Written now: the bulk update below refers to the user, and runs straight in the database.
        users.saveAndFlush(user);
        if (superadmin && auth.isFirstSuperadmin(user.getEmail())) {
            campaigns.assignOwnerless(user.getId());
        }
        return roleOf(account);
    }

    /** The user a new way to sign in is for: see {@link #signedIn(Account, UUID)}. Saved, if new. */
    private AppUser userFor(String email, boolean verified, String name, UUID signedInUserId) {
        if (verified) {
            Optional<AppUser> same = identities.findByEmailAndEmailVerifiedTrue(email).stream()
                    .map(identity -> users.findById(identity.getUserId()))
                    .flatMap(Optional::stream)
                    .findFirst()
                    .or(() -> users.findByEmailOrderByLastSignedInAtDesc(email).stream().findFirst());
            if (same.isPresent()) {
                return same.get();
            }
        }
        if (signedInUserId != null) {
            Optional<AppUser> current = users.findById(signedInUserId).filter(user -> !isBlocked(user.getId()));
            if (current.isPresent()) {
                return current.get();
            }
        }
        return users.saveAndFlush(new AppUser(verified ? email : null, name));
    }

    /** Every user, those waiting for approval first, then by email; for admins (see AccessControl.md). */
    @Transactional(readOnly = true)
    public List<AdminUserDto> list(Actor actor) {
        requireAdmin(actor);
        List<AppUser> all = users.findAll();
        Map<UUID, List<String>> methods = identities.findByUserIdIn(all.stream().map(AppUser::getId).toList())
                .stream()
                .collect(Collectors.groupingBy(UserIdentity::getUserId, Collectors.mapping(
                        identity -> identity.getProvider().name(), Collectors.toList())));
        return all.stream()
                .sorted(Comparator.comparing((AppUser user) -> user.getStatus() != UserStatus.PENDING)
                        .thenComparing(Users::label))
                .map(user -> dto(user, methods.getOrDefault(user.getId(), List.of())))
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
        return dto(users.save(user), identities.findByUserIdIn(List.of(userId)).stream()
                .map(identity -> identity.getProvider().name())
                .toList());
    }

    /** The approved user with the email (as Google last gave it); 404 when there is none. */
    @Transactional(readOnly = true)
    public AppUser approvedUserWithEmail(String email) {
        String normalized = normalized(email);
        if (normalized == null) {
            throw Errors.notFound("No approved user with that email");
        }
        return users.findByEmailOrderByLastSignedInAtDesc(normalized).stream()
                .filter(user -> user.getStatus() == UserStatus.APPROVED || auth.isSuperadmin(user.getEmail()))
                .findFirst()
                .orElseThrow(() -> Errors.notFound("No approved user with that email"));
    }

    /** How a user is shown: their email, or their name when they have none (signed in only with Telegram). */
    public static String label(AppUser user) {
        if (user.getEmail() != null) {
            return user.getEmail();
        }
        return user.getName() == null || user.getName().isBlank() ? "(no name)" : user.getName();
    }

    private static void requireAdmin(Actor actor) {
        if (actor == null || actor.role() == null || !actor.role().isAdmin()) {
            throw Errors.forbidden("Only an admin can do that");
        }
    }

    private AdminUserDto dto(AppUser user, List<String> methods) {
        return new AdminUserDto(user.getId(), user.getEmail(), user.getName(), user.getStatus(), user.isAdmin(),
                auth.isSuperadmin(user.getEmail()), user.getCreatedAt(), user.getLastSignedInAt(), methods);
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
    public Optional<AppUser> userOf(Account account) {
        if (roleOf(account) == ServerRole.BLOCKED) {
            return Optional.empty();
        }
        return identities.findByProviderAndSubject(account.provider(), account.subject())
                .flatMap(identity -> users.findById(identity.getUserId()));
    }

    /**
     * What the account may do now; PENDING for an account that has not signed in yet (and is no superadmin). A user
     * whose verified email is a superadmin's is one, whichever way they signed in.
     */
    @Transactional(readOnly = true)
    public ServerRole roleOf(Account account) {
        if (isSuperadmin(account)) {
            return ServerRole.SUPERADMIN;
        }
        return identities.findByProviderAndSubject(account.provider(), account.subject())
                .flatMap(identity -> users.findById(identity.getUserId()))
                .map(user -> auth.isSuperadmin(user.getEmail()) ? ServerRole.SUPERADMIN : switch (user.getStatus()) {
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
    private boolean isSuperadmin(Account account) {
        return account.emailVerified() && auth.isSuperadmin(account.email());
    }

    /** The email trimmed and in lower case; null for none. */
    private static String normalized(String email) {
        String trimmed = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        return trimmed.isEmpty() ? null : trimmed;
    }
}
