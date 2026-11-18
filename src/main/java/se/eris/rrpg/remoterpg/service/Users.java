package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;

import java.time.Instant;
import java.util.Locale;
import java.util.Optional;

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
