package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Function;
import java.util.function.Supplier;

/**
 * The users and their ways to sign in, for the questions asked on every request and every frame of a socket (who is
 * signed in, what they may do, whether they are blocked): answered from what the server keeps read of them
 * ({@link UserRows}) while {@link UserChanges} tells it is what the database holds, and from the database otherwise.
 * Each question is answered from one of the two throughout ({@link #read}), and what it works out is written once,
 * over a {@link Lookup}, so the two cannot come to differ. Changing users goes on through the repositories, under
 * their locks ({@link #stored}).
 */
@Component
class UserDirectory {

    /** Where users and their ways to sign in are looked up. */
    interface Lookup {

        Optional<AppUser> user(UUID userId);

        /** Those of the users that exist. */
        List<AppUser> users(Collection<UUID> userIds);

        Optional<UserIdentity> way(SignInProvider provider, String subject);

        /** The ways the user signs in; they are not to be changed. */
        List<UserIdentity> waysOf(UUID userId);

        /** Every way to sign in with the provider; they are not to be changed. */
        List<UserIdentity> waysWith(SignInProvider provider);
    }

    private final AppUserRepository users;
    private final UserIdentityRepository identities;
    /** The users as kept; null when the database is to be asked. */
    private final Supplier<@Nullable UserRows> kept;
    private final ReentrantLock reading = new ReentrantLock();
    private final Lookup stored = new Lookup() {
        @Override
        public Optional<AppUser> user(UUID userId) {
            return users.findById(userId);
        }

        @Override
        public List<AppUser> users(Collection<UUID> userIds) {
            return users.findAllById(userIds);
        }

        @Override
        public Optional<UserIdentity> way(SignInProvider provider, String subject) {
            return identities.findByProviderAndSubject(provider, subject);
        }

        @Override
        public List<UserIdentity> waysOf(UUID userId) {
            return identities.findByUserIdIn(List.of(userId));
        }

        @Override
        public List<UserIdentity> waysWith(SignInProvider provider) {
            return identities.findByProvider(provider);
        }
    };

    @Autowired
    UserDirectory(AppUserRepository users, UserIdentityRepository identities, UserChanges changes,
                  PlatformTransactionManager transactions) {
        this.users = users;
        this.identities = identities;
        // In a transaction of their own, so that they are as committed, whatever the caller's has changed or read.
        TransactionTemplate own = new TransactionTemplate(transactions);
        own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        own.setReadOnly(true);
        this.kept = () -> changes.rows((rows, changed) -> oneAtATime(() -> Objects.requireNonNull(own.execute(
                _ -> rows == null ? UserRows.of(users.findAll(), identities.findAll())
                        : rows.with(changed, users.findAllById(changed), identities.findByUserIdIn(changed))))));
        changes.afterChange(kept::get);
    }

    /** One that always asks the repositories, keeping nothing: for unit tests with repositories of their own. */
    private UserDirectory(AppUserRepository users, UserIdentityRepository identities) {
        this.users = users;
        this.identities = identities;
        this.kept = () -> null;
    }

    static UserDirectory asking(AppUserRepository users, UserIdentityRepository identities) {
        return new UserDirectory(users, identities);
    }

    /** Reads users again, unless another thread is doing so: then null, and the database is asked this once. */
    private @Nullable UserRows oneAtATime(Supplier<UserRows> read) {
        if (!reading.tryLock()) {
            return null;
        }
        try {
            return read.get();
        } finally {
            reading.unlock();
        }
    }

    /** The database itself, for whoever changes users: what they read there is locked or changed by them. */
    Lookup stored() {
        return stored;
    }

    /**
     * Answers a question about users, from what is kept of them when that is what the database holds, else from the
     * database: one of the two for the whole question.
     */
    <T> T read(Function<Lookup, T> question) {
        UserRows rows = kept.get();
        return question.apply(rows == null ? stored : new Kept(rows));
    }

    /** What is kept read of the users; a user is handed out as a copy, the caller's to change. */
    private record Kept(UserRows rows) implements Lookup {

        @Override
        public Optional<AppUser> user(UUID userId) {
            return Optional.ofNullable(rows.users().get(userId)).map(AppUser::detachedCopy);
        }

        @Override
        public List<AppUser> users(Collection<UUID> userIds) {
            return userIds.stream().distinct().map(rows.users()::get).filter(Objects::nonNull)
                    .map(AppUser::detachedCopy).toList();
        }

        @Override
        public Optional<UserIdentity> way(SignInProvider provider, String subject) {
            return Optional.ofNullable(rows.ways().get(new UserRows.Way(provider, subject)));
        }

        @Override
        public List<UserIdentity> waysOf(UUID userId) {
            return rows.waysOf().getOrDefault(userId, List.of());
        }

        @Override
        public List<UserIdentity> waysWith(SignInProvider provider) {
            return rows.ways().values().stream().filter(way -> way.getProvider() == provider).toList();
        }
    }
}
