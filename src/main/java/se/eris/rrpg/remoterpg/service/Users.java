package se.eris.rrpg.remoterpg.service;

import org.hibernate.exception.ConstraintViolationException;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AdminUserDto;
import se.eris.rrpg.remoterpg.dto.UpdateUserRequest;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * The people who sign in (with Google, Discord or Telegram), and what each may do on the server (see
 * AccessControl.md). The role is worked out afresh on every request from the users as the database holds them and the
 * configuration, so approving, blocking or making someone admin takes effect at once. The users are kept read in
 * memory for that ({@link UserDirectory}) while nothing changes one, and asked of the database while something does.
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
        public static @NonNull Account google(String sub, String email, boolean emailVerified, String name) {
            return new Account(SignInProvider.GOOGLE, sub, email, emailVerified, name);
        }
    }

    /** An account's user (null when it has never signed in, or is blocked) and what it may do now. */
    public record SignIn(AppUser user, ServerRole role) {
    }

    /**
     * A sign-in as recorded: what the account may do, and how many times its user had been blocked, read together, so
     * that a block made after this read makes the sign-in count for nothing (see {@link AppUser#getTimesBlocked}); its
     * user, and the id of the way to sign in it was.
     */
    public record Recorded(ServerRole role, int timesBlocked, UUID userId, UUID way) {
    }

    /**
     * What a user's campaign logins are kept with and checked against: how many times the user has been blocked
     * ({@link #NEVER_COUNTS} while blocked), and the ids of the ways they sign in.
     */
    public record LoginsOf(int timesBlocked, Set<UUID> ways) {
    }

    /**
     * What a sign-in on a browser that is signed in was asked for: to be a way to sign in for the user, or, with
     * {@code again}, to be the one of theirs with that id once more. The browser is signed in with the way {@code with}
     * (null: not looked at), and the user had been blocked {@code timesBlocked} times then: both must still be so as
     * the sign-in is recorded.
     */
    public record AskedFor(UUID userId, @Nullable UUID again, @Nullable UUID with, int timesBlocked) {

        /** Asked for by a browser whose own sign-in is not looked at. */
        AskedFor(UUID userId, @Nullable UUID again) {
            this(userId, again, null, 0);
        }
    }

    /**
     * A sign-in that is not what was asked for ({@link AskedFor}): one to be added is another account's already, or one
     * made once more is not the one of the user's it was to be ({@code again}), or no longer theirs; or the browser
     * that asked is no longer signed in to the account.
     */
    public static final class AnotherAccount extends RuntimeException {
        private final boolean again;

        AnotherAccount(boolean again) {
            super(again ? "Another account was signed in with" : "The sign-in belongs to another account");
            this.again = again;
        }

        public boolean again() {
            return again;
        }
    }

    /** A sign-in would be the user's as one more way to sign in, and too many were added to them in the last day. */
    public static final class TooManyAdded extends RuntimeException {
        TooManyAdded() {
            super("Too many ways to sign in were added in a day");
        }
    }

    /**
     * A sign-in would be the user's as one more way to sign in, and they have {@link #MOST_WAYS}: because it was asked
     * for ({@code asked}), or because it has a verified email of theirs. A {@code blocked} user would be refused with
     * room for it too.
     */
    public static final class TooManyWays extends RuntimeException {
        private final boolean asked;
        private final boolean blocked;

        TooManyWays(boolean asked, boolean blocked) {
            super("The user has as many ways to sign in as there may be");
            this.asked = asked;
            this.blocked = blocked;
        }

        public boolean blocked() {
            return blocked;
        }

        public boolean asked() {
            return asked;
        }
    }

    /**
     * The name a new user was to have was taken by somebody else at the same moment: nothing was saved, and the sign-in
     * recorded once more gives them another.
     */
    public static final class NameJustTaken extends RuntimeException {
        NameJustTaken(Throwable cause) {
            super("The new user's name was taken at the same moment", cause);
        }
    }

    /**
     * Someone new has signed up and waits for an admin's approval: published when their user is made, and heard once
     * the sign-in is committed ({@link SignUpNotices}). Their email is null when no provider verified one.
     */
    public record SignedUp(UUID userId, String displayName, String email, SignInProvider provider) {
    }

    /** The user's account has been deleted ({@link AccountDeletion}): published as its row goes. */
    public record AccountDeleted(UUID userId) {
    }

    /**
     * What a sign-in or campaign login made while its user is blocked is kept with: no user has been blocked this many
     * times, so it never counts, not even once they are let back in (see {@link AppUser#getTimesBlocked}).
     */
    public static final int NEVER_COUNTS = -1;

    /** The order of a user's ways to sign in: by when they were added, then by id, so the same every time. */
    static final Comparator<UserIdentity> OLDEST_FIRST =
            Comparator.comparing(UserIdentity::getCreatedAt).thenComparing(UserIdentity::getId);

    /** How many numbered names {@link #freeDisplayName} asks about at most in one query. */
    private static final int MOST_NAMES_ASKED = 1024;

    /**
     * How many ways to sign in a user may have at a time (the frontend has it too: MOST_SIGN_IN_WAYS). Who had more
     * before there was a most keeps them. It bounds how many that were there for a day can be removed within one, and
     * so the emails that tell of it ({@link MailLimit#MOST_GONE}).
     */
    static final int MOST_WAYS = 5;

    /**
     * How many ways to sign in are added to a user in a day, those removed since counted, and how often the same one
     * is, to whichever users: each time is told of in messages ({@link SignInNotices}), of which nobody may have the
     * server send as many as they like, not by deleting their account and signing up again either.
     */
    static final int MOST_ADDED_A_DAY = 5;

    /**
     * How long a new display name, and whoever needs the name for a new place in a campaign, waits for a lock, as
     * PostgreSQL writes it: for each it meets, so for several that end one after the other longer in all.
     */
    private static final String RENAME_WAITS = "2s";

    /** The unique index on the display names' keys, by which the database refuses a name somebody has. */
    private static final String NAME_INDEX = "app_user_display_name_key";

    /** Who is changing their own display name just now, by user id: see {@link #oneAtATime}. */
    private final Set<UUID> renamingThemselves = ConcurrentHashMap.newKeySet();
    private final MissLimit added = new MissLimit(MOST_ADDED_A_DAY, Duration.ofDays(1), System::currentTimeMillis);
    private final AppUserRepository users;
    private final UserIdentityRepository identities;
    private final RrpgAuthProperties auth;
    private final ApplicationEventPublisher events;
    /** Where the questions of every request are answered, from memory when it holds what the database does. */
    private final UserDirectory directory;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;

    public Users(AppUserRepository users, UserIdentityRepository identities, RrpgAuthProperties auth,
                 ApplicationEventPublisher events, UserDirectory directory, Limits limits) {
        this.limits = limits;
        this.directory = directory;
        this.users = users;
        this.identities = identities;
        this.auth = auth;
        this.events = events;
        DisplayNames.lookalikeCount(); // loads the look-alike table now: a missing one stops the startup
    }

    /**
     * Records a sign-in (see AccessControl.md). An account signed in with before is its user's. A new one becomes a
     * way to sign in for: the user with the same verified email (so Google and Discord with one address are one
     * person), else the user already signed in on this browser ({@code signedInUserId}), else a new user, pending
     * until an admin approves them (a superadmin is approved at once), and the admins are told ({@link SignedUp}).
     * Returns their role.
     *
     * @throws AnotherAccount when it is to be a way to sign in for {@code signedInUserId}, and is another user's: the
     *                        one's who signed in with it before, or who has its verified email
     */
    public ServerRole signedIn(Account account, UUID signedInUserId) {
        return record(account, signedInUserId).role();
    }

    /**
     * Records a sign-in, as {@link #signedIn}, and returns how many times its user had been blocked too, read with the
     * status that decides whether the sign-in is refused: a sign-in keeps it (see UserAccess), and counts only while it
     * is still so.
     */
    public @NonNull Recorded record(Account account, @Nullable UUID signedInUserId) {
        return recordAsked(account, signedInUserId == null ? null : new AskedFor(signedInUserId, null));
    }

    /**
     * Records a sign-in, as {@link #record}, on a browser where it was asked for ({@code asked}; null when it was not,
     * and is an account of its own).
     *
     * @throws TooManyAdded when it would add a way to sign in to a user who was given {@link #MOST_ADDED_A_DAY} in the
     *                      last day, or one that was added as often
     * @throws TooManyWays  when it would add one to a user who has {@link #MOST_WAYS}
     * @throws NameJustTaken when a new user's name was taken at the same moment: to be recorded once more, in a
     *                       transaction of its own
     */
    public @NonNull Recorded recordAsked(Account account, @Nullable AskedFor asked) {
        UUID signedInUserId = asked == null ? null : asked.userId();
        String email = normalized(account.email());
        boolean verified = account.emailVerified() && email != null;
        lockInOrder(account, verified ? email : null, signedInUserId);
        if (asked != null) {
            requireAsAsked(account, verified ? email : null, asked);
        }
        UserIdentity identity = identities.findByProviderAndSubject(account.provider(), account.subject())
                .flatMap(this::stillTheirsOnceLocked)
                .orElseGet(() -> added(account, new UserIdentity(userFor(account.provider(), email, verified,
                        account.name(), signedInUserId, isSuperadmin(account)).getId(), account.provider(),
                        account.subject()), asked != null));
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
        // By any of their ways to sign in: one stored as blocked (from before a superadmin could not be) is let back in
        boolean superadmin = isSuperadmin(account) || isSuperadmin(user);
        if (superadmin) {
            user.setStatus(UserStatus.APPROVED);
        }
        users.saveAndFlush(user);
        // The user as read above, once: the status the role comes from and the times blocked are of one read
        return new Recorded(roleOf(account, directory.stored()), user.getTimesBlocked(), user.getId(),
                identity.getId());
    }

    /** The new way to sign in, of which the user is told when they had one before (see {@link SignInNotices}). */
    private UserIdentity added(Account with, UserIdentity way, boolean asked) {
        List<UserIdentity> before = identities.findByUserIdIn(List.of(way.getUserId())).stream()
                .sorted(OLDEST_FIRST).toList();
        if (before.size() >= MOST_WAYS) { // counted with the user locked: two at once do not both get the last place
            boolean blocked = !isSuperadmin(with)
                    && users.findById(way.getUserId()).filter(this::isBlocked).isPresent();
            throw new TooManyWays(asked, blocked);
        }
        if (!before.isEmpty()) {
            UUID account = UUID.nameUUIDFromBytes(
                    (way.getProvider() + " " + way.getSubject()).getBytes(StandardCharsets.UTF_8));
            if (added.exhausted(way.getUserId()) || added.exhausted(account)) {
                throw new TooManyAdded();
            }
            added.miss(way.getUserId());
            added.miss(account);
            AppUser user = users.findById(way.getUserId()).orElseThrow();
            events.publishEvent(SignInWayChanged.added(way, before,
                    about(user, isSuperadmin(with) || isSuperadmin(user, before), true)));
        }
        return way;
    }

    /**
     * The user, for an email about them, to whichever address; a superadmin's status says approved only once they have
     * signed in as one.
     */
    static MailMessages.About about(AppUser user, boolean superadmin, boolean added) {
        return new MailMessages.About(user.getId(), superadmin || user.getStatus() == UserStatus.APPROVED,
                user.getCreatedAt(), added, false, false);
    }

    /**
     * Refuses a sign-in that is not what was asked for. The user is locked by now, so what is found here stays so: a
     * removal or a block at the same moment is over, and what it took away is not given back, or waits.
     */
    private void requireAsAsked(Account account, @Nullable String verifiedEmail, AskedFor asked) {
        if (asked.with() != null && !stillSignedIn(asked)) {
            throw new AnotherAccount(asked.again() != null);
        }
        if (asked.again() != null) {
            identities.findByProviderAndSubject(account.provider(), account.subject())
                    .filter(way -> way.getId().equals(asked.again()) && way.getUserId().equals(asked.userId()))
                    .orElseThrow(() -> new AnotherAccount(true));
        } else if (theirs(account, verifiedEmail).filter(owner -> !owner.equals(asked.userId())).isPresent()) {
            throw new AnotherAccount(false);
        }
    }

    /**
     * Whether the browser that asked is signed in with a way the user still has, and they were not blocked since: as
     * the database has it now that the user is locked. The user's row was read first as it was locked; the way may
     * have been read before.
     */
    private boolean stillSignedIn(AskedFor asked) {
        return users.findById(asked.userId()).filter(user -> user.getTimesBlocked() == asked.timesBlocked()).isPresent()
                && identities.isOf(asked.with(), asked.userId());
    }

    /** The user the account is already: who signed in with it before, else who has its verified email. */
    private Optional<UUID> theirs(Account account, @Nullable String verifiedEmail) {
        return identities.findByProviderAndSubject(account.provider(), account.subject()).map(UserIdentity::getUserId)
                .or(() -> verifiedEmail == null ? Optional.empty() : withVerifiedEmail(verifiedEmail));
    }

    /**
     * Locks, in the order of their ids, the users this sign-in may lock below when there is more than one: the user of
     * the way to sign in, the user with its verified email and the user signed in on the browser. Two sign-ins that
     * lock two of the same users then lock them in the same order, so neither waits for the other for good; the locks
     * below find them locked already. A user that changes meanwhile (a block taking an email away) is locked below
     * where it is found, as before. The user signed in on the browser, who asked for the sign-in, is locked also when
     * alone, for what is checked next ({@link #requireAsAsked}).
     */
    private void lockInOrder(Account account, @Nullable String verifiedEmail, @Nullable UUID signedInUserId) {
        Set<UUID> ids = new TreeSet<>();
        identities.findByProviderAndSubject(account.provider(), account.subject())
                .map(UserIdentity::getUserId).ifPresent(ids::add);
        if (verifiedEmail != null) {
            withVerifiedEmail(verifiedEmail).ifPresent(ids::add);
        }
        if (signedInUserId != null) {
            ids.add(signedInUserId);
        }
        if (ids.size() > 1 || signedInUserId != null) {
            ids.forEach(users::findLockedById);
        }
    }

    /**
     * The way to sign in as it is once its user is locked, as a block locks them ({@link #update}): a sign-in at the
     * same moment as a block waits for it, and finds the way gone if the block took it away (it is then a new way to
     * sign in, see {@link #userFor}). Empty then.
     */
    private Optional<UserIdentity> stillTheirsOnceLocked(UserIdentity found) {
        users.findLockedById(found.getUserId());
        return identities.findByProviderAndSubject(found.getProvider(), found.getSubject());
    }

    /**
     * The user a new way to sign in is for: see {@link #signedIn(Account, UUID)}. Saved, if new; a new one who is no
     * superadmin waits for approval, which the admins are told of. A user it is given to is locked first, as a block
     * locks them, and found again: a block at the same moment may have taken the email from them, and leaves a blocked
     * user no new way to sign in. The lock is the first read of the user here, so the user is as the block left them.
     */
    private AppUser userFor(SignInProvider provider, @Nullable String email, boolean verified, @Nullable String name,
                            @Nullable UUID signedInUserId, boolean superadmin) {
        if (verified) {
            Optional<AppUser> same = withVerifiedEmail(email)
                    .flatMap(users::findLockedById)
                    .filter(locked -> withVerifiedEmail(email).filter(locked.getId()::equals).isPresent());
            if (same.isPresent()) {
                return same.get();
            }
        }
        if (signedInUserId != null) {
            Optional<AppUser> current = users.findLockedById(signedInUserId).filter(user -> !isBlocked(user));
            if (current.isPresent()) {
                return current.get();
            }
        }
        String base = name != null && !name.isBlank() ? name
                : email != null ? email.substring(0, email.indexOf('@') < 1 ? email.length() : email.indexOf('@'))
                : null;
        AppUser user = withNameOr(NameJustTaken::new, () -> users.saveAndFlush(new AppUser(verified ? email : null,
                name, freeDisplayName(base, superadmin))));
        if (!superadmin) {
            events.publishEvent(new SignedUp(user.getId(), user.getDisplayName(), user.getEmail(), provider));
        }
        return user;
    }

    /**
     * The id of the user with the verified email: of the first way to sign in that a provider verified it for (the
     * oldest, then by id, so the same one every time), else their own. Their id only, the user not read: see
     * {@link #userFor}.
     */
    private Optional<UUID> withVerifiedEmail(String email) {
        return identities.findByEmailAndEmailVerifiedTrueOrderByCreatedAtAscIdAsc(email).stream()
                .map(UserIdentity::getUserId)
                .filter(users::existsById)
                .findFirst()
                .or(() -> users.idsByEmail(email).stream().findFirst());
    }

    /**
     * A display name for a new user from the name a provider gave (else "Player"): tidied and cut to length; not one
     * that looks like an admin's unless they are a superadmin; and, if someone has one with the same key (one that
     * shows the same), with the first free " 2", " 3"... after it. The names are asked about many at a time: the first
     * 64, then twice as many as the time before, so a sign-in with many "Player n" taken asks once or a few times.
     */
    private String freeDisplayName(@Nullable String base, boolean superadmin) {
        int most = Math.toIntExact(limits.of(Limit.DISPLAY_NAME_LENGTH));
        String name = usableName(base, most, superadmin);
        int from = 1;
        for (int batch = 64; ; batch = Math.min(batch * 2, MOST_NAMES_ASKED)) {
            Map<String, String> byKey = new LinkedHashMap<>();
            for (int n = from; n < from + batch; n++) {
                String suffix = " " + n;
                String candidate = n == 1 ? name
                        : usableName(name, most - suffix.length(), superadmin) + suffix;
                byKey.putIfAbsent(DisplayNames.key(candidate), candidate);
            }
            Set<String> taken = new HashSet<>(users.takenDisplayNameKeys(byKey.keySet()));
            for (Map.Entry<String, String> candidate : byKey.entrySet()) {
                if (!taken.contains(candidate.getKey())) {
                    return candidate.getValue();
                }
            }
            from += batch;
        }
    }

    /**
     * The name tidied as one a user gives themselves (see {@link DisplayNames#tidied}), without emoji (see
     * {@link DisplayNames#withoutEmoji}), and cut to at most {@code length} characters, then judged as it is kept:
     * "Player" when nothing is left of it or it looks like an admin's (for all but a superadmin).
     */
    private static String usableName(@Nullable String name, int length, boolean superadmin) {
        String cleaned = DisplayNames.withoutEmoji(name);
        if (cleaned.length() > length) {
            // Tidied again: the cut may leave half a character, or blanks or a joiner, at the end
            cleaned = DisplayNames.tidied(cleaned.substring(0, length));
        }
        return cleaned.isEmpty() || (!superadmin && DisplayNames.looksLikeAdmin(cleaned)) ? "Player" : cleaned;
    }

    /**
     * Changes the name the user is shown by (see AccessControl.md): the user themselves, an admin for users who are no
     * admins, or a superadmin for those and admins; nobody else changes a superadmin's. Tidied
     * ({@link DisplayNames#tidied}); 409 when someone else has one with the same key (one that shows the same, ignoring
     * case), or takes one at the same moment; 400 when it looks like an admin's and the user is not an admin; 403 for a
     * blocked user's own change; 429 when the user is being changed, or something saved as theirs, and that takes
     * longer than {@link #RENAME_WAITS}, or when another change of the user's own is under way. The caller renames the
     * user's participants in their campaigns.
     */
    public AppUser setDisplayName(Actor actor, UUID userId, String name) {
        if (actor == null || !(userId.equals(actor.userId()) || (actor.role() != null && actor.role().isAdmin()))) {
            throw Errors.forbidden("Only you or an admin can change your name");
        }
        if (userId.equals(actor.userId())) {
            oneAtATime(userId);
        }
        return renamed(actor, userId, name);
    }

    /** The user with the new name, for {@link #setDisplayName}, which says what is refused. */
    private AppUser renamed(Actor actor, UUID userId, String name) {
        boolean own = userId.equals(actor.userId());
        if (own) {
            // What can be refused without the user is refused before the wait below, which keeps a connection. Whether
            // a name like an admin's is taken is said only to those who may have one, once the user is read
            String asked = DisplayNames.checked(name, true);
            if (!DisplayNames.looksLikeAdmin(asked)) {
                requireFree(asked, userId);
            }
        }
        // Locked: of two renames at once the later starts from the name the earlier gave, so that the name and the key
        // it is compared by, of which only what changed is written, are always of the same rename
        lockForRename(userId);
        AppUser user = user(userId);
        if (own && isBlocked(user)) {
            throw Errors.forbidden("This account is blocked"); // while the rename waited
        }
        requireMayRename(actor, user);
        String cleaned = DisplayNames.checked(name, isAdmin(user));
        limits.requireLength(Limit.DISPLAY_NAME_LENGTH, "Name", cleaned, user.getDisplayName());
        requireFree(cleaned, userId);
        user.setDisplayName(cleaned);
        // Free a moment ago: somebody else may be taking it now
        return withNameOr(_ -> taken(cleaned), () -> waitingShortly(() -> users.saveAndFlush(user)));
    }

    /** Saves a user with a new name; when somebody else took the name at the same moment, {@code taken} is thrown. */
    private static AppUser withNameOr(Function<DataIntegrityViolationException, RuntimeException> taken,
                                      Supplier<AppUser> save) {
        try {
            return save.get();
        } catch (DataIntegrityViolationException e) {
            throw e.getCause() instanceof ConstraintViolationException refused
                    && NAME_INDEX.equals(refused.getConstraintName()) ? taken.apply(e) : e;
        }
    }

    private static ResponseStatusException taken(String name) {
        return Errors.conflict("Someone is called " + name + " already");
    }

    /** Refuses (409) a name that shows the same as another user's. */
    private void requireFree(String cleaned, UUID userId) {
        if (users.idByDisplayNameKey(DisplayNames.key(cleaned)).filter(other -> !other.equals(userId)).isPresent()) {
            throw taken(cleaned);
        }
    }

    /**
     * Locks the user for a new display name until the transaction ends. Fully at once, so that a rename that waits for
     * what is being saved as the user's does not have the lesser lock meanwhile, for which a block of them would wait;
     * and only for {@link #RENAME_WAITS}, as whoever waits keeps a database connection.
     */
    private void lockForRename(UUID userId) {
        users.waitForLocksAtMost(RENAME_WAITS);
        waitingShortly(() -> users.lockFully(userId));
    }

    /**
     * Refuses (429) a user's change of their own name while another of theirs is under way, until its transaction ends:
     * each that waits keeps a database connection, and one user is not to keep many. Asked before the transaction's
     * first statement, so that one refused takes none (see {@code LazyConnections}). An admin's change of them does not
     * count, so that nobody keeps an admin from it.
     */
    private void oneAtATime(UUID userId) {
        if (!renamingThemselves.add(userId)) {
            throw beingChanged(null);
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                renamingThemselves.remove(userId);
            }
        });
    }

    /** Does what needs a user's row for their name, refused (429) when it waited too long for a lock. */
    private static <T> T waitingShortly(Supplier<T> part) {
        try {
            return part.get();
        } catch (PessimisticLockingFailureException e) {
            throw beingChanged(e);
        }
    }

    private static ResponseStatusException beingChanged(@Nullable Throwable cause) {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "The account is being changed just now; try again in a moment", cause);
    }

    /** Refuses unless it is the user themselves, or no superadmin and, unless a superadmin asks, no admin either. */
    private void requireMayRename(Actor actor, AppUser user) {
        if (user.getId().equals(actor.userId())) {
            return;
        }
        if (isSuperadmin(user)) {
            throw Errors.forbidden("Only a superadmin themselves can change their name");
        }
        if (user.isAdmin() && actor.role() != ServerRole.SUPERADMIN) {
            throw Errors.forbidden("Only a superadmin can rename another admin");
        }
    }

    /** Whether the user with this id (none: a guest) is an admin now. */
    public boolean isAdmin(@Nullable UUID userId) {
        return userId != null && directory.read(lookup -> lookup.user(userId).map(this::isAdmin).orElse(false));
    }

    /** Which of the users with these ids are admins now, read at once (a campaign's members, say). */
    public @NonNull Set<UUID> adminsAmong(Collection<UUID> userIds) {
        if (userIds.isEmpty()) {
            return Set.of();
        }
        return directory.read(lookup -> lookup.users(userIds).stream()
                .filter(this::isAdmin)
                .map(AppUser::getId)
                .collect(Collectors.toSet()));
    }

    /** Whether the user is an approved admin, or a superadmin from the configuration. */
    public boolean isAdmin(AppUser user) {
        return auth.isSuperadmin(user.getEmail()) || (user.isAdmin() && user.getStatus() == UserStatus.APPROVED);
    }

    /** What a user is sent on Telegram: the chat, null when they have no Telegram account here, and what they want. */
    public record OnTelegram(@Nullable String chat, boolean outageMessages) {
    }

    /** Where the user is reached on Telegram: at the account there they added first, as {@link #chatsForOutages}. */
    public @NonNull OnTelegram onTelegram(UUID userId) {
        return directory.read(lookup -> new OnTelegram(lookup.waysOf(userId).stream()
                .filter(way -> way.getProvider() == SignInProvider.TELEGRAM)
                .sorted(OLDEST_FIRST)
                .map(UserIdentity::getSubject).findFirst().orElse(null),
                lookup.user(userId).map(user -> user.getSettings().wantsOutageMessages()).orElse(false)));
    }

    /** The Telegram chats of the admins and superadmins who want to know when the database is away, by their ids. */
    public @NonNull Map<UUID, String> chatsForOutages() {
        return directory.read(lookup -> {
            Map<UUID, String> chats = new LinkedHashMap<>();
            for (UserIdentity way : lookup.waysWith(SignInProvider.TELEGRAM).stream().sorted(OLDEST_FIRST).toList()) {
                lookup.user(way.getUserId())
                        .filter(user -> isAdmin(user) && user.getSettings().wantsOutageMessages())
                        .ifPresent(user -> chats.putIfAbsent(user.getId(), way.getSubject()));
            }
            return chats;
        });
    }

    /** Every user, those waiting for approval first, then by display name; for admins (see AccessControl.md). */
    @Transactional(readOnly = true)
    public @NonNull List<AdminUserDto> list(Actor actor) {
        requireAdmin(actor);
        return dtos(users.findAll().stream()
                .sorted(Comparator.comparing((AppUser user) -> user.getStatus() != UserStatus.PENDING)
                        .thenComparing(AppUser::getDisplayName, String.CASE_INSENSITIVE_ORDER))
                .toList());
    }

    /** The users as the Users page shows them, in the same order; their ways to sign in are read all at once. */
    private @NonNull List<AdminUserDto> dtos(List<AppUser> shown) {
        Map<UUID, List<UserIdentity>> theirs = identities.findByUserIdIn(shown.stream().map(AppUser::getId).toList())
                .stream().collect(Collectors.groupingBy(UserIdentity::getUserId));
        return shown.stream().map(user -> dto(user, theirs.getOrDefault(user.getId(), List.of()))).toList();
    }

    /** The ways the user signs in (GOOGLE, DISCORD, TELEGRAM), so the home page offers them only the others. */
    @Transactional(readOnly = true)
    public List<String> methodsOf(UUID userId) {
        return methodsOf(List.of(userId)).getOrDefault(userId, List.of());
    }

    /** The ways each of the users signs in, by user; none for a user without any. */
    private Map<UUID, List<String>> methodsOf(Collection<UUID> userIds) {
        return identities.findByUserIdIn(userIds).stream()
                .collect(Collectors.groupingBy(UserIdentity::getUserId, Collectors.mapping(
                        identity -> identity.getProvider().name(), Collectors.toList())));
    }

    /**
     * Changes a user's status, admin flag or display name (see AccessControl.md). Admins approve, block and unblock
     * users; only a superadmin changes an admin, or makes or unmakes admins. Nobody changes a superadmin's status (they
     * are named in the configuration) or their own, so nobody can lock themselves out. Who renames whom, see
     * {@link #setDisplayName}. Takes effect on the user's next request. A status chosen from a list that was out of
     * date is refused (409).
     */
    public AdminUserDto update(Actor actor, UUID userId, UpdateUserRequest request) {
        requireAdmin(actor);
        // Locked: two admins changing the user at once change it one after the other, neither change lost
        if (request.displayName() != null) {
            // As setDisplayName does, before the lesser lock
            if (userId.equals(actor.userId())) {
                oneAtATime(userId);
            }
            lockForRename(userId);
        }
        AppUser user = users.findLockedById(userId).orElseThrow(() -> Errors.notFound("No such user"));
        if (request.status() != null || request.admin() != null) {
            changeStatusOrAdmin(actor, user, request);
        }
        if (request.displayName() != null) {
            user = renamed(actor, userId, request.displayName());
        }
        return dto(user, identities.findByUserIdIn(List.of(userId)));
    }

    /**
     * Removes every way to sign in of the user's but the first, and makes the user's email the first one's again (none,
     * unless a provider verified it): those added later, also by whoever held a sign-in of theirs, and their emails,
     * through which a new way to sign in would become theirs, go with a block. Once let back in, the user adds them
     * again (see AccessControl.md).
     */
    private void keepOnlyTheFirstWayToSignIn(AppUser user) {
        List<UserIdentity> ways = identities.findByUserIdIn(List.of(user.getId())).stream()
                .sorted(OLDEST_FIRST)
                .toList();
        if (ways.isEmpty()) {
            return;
        }
        UserIdentity first = ways.getFirst();
        identities.deleteAll(ways.subList(1, ways.size()));
        user.setEmail(first.isEmailVerified() ? first.getEmail() : null);
    }

    /**
     * Changes the user's status or admin flag: never a superadmin's (they are named in the configuration) or the
     * caller's own; an admin's only by a superadmin, who alone makes and unmakes admins.
     */
    private void changeStatusOrAdmin(Actor actor, AppUser user, UpdateUserRequest request) {
        requireMayChange(actor, user);
        boolean superadmin = actor.role() == ServerRole.SUPERADMIN;
        if (request.admin() != null && request.admin() != user.isAdmin() && !superadmin) {
            throw Errors.forbidden("Only a superadmin can make or unmake admins");
        }
        if (request.status() != null) {
            requireStillAsShown(user, request);
            user.setStatus(request.status());
            if (request.status() == UserStatus.BLOCKED) {
                // Every sign-in and campaign login of theirs made before stops counting, also once they are let back in
                user.setTimesBlocked(user.getTimesBlocked() + 1);
                keepOnlyTheFirstWayToSignIn(user);
            }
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
        // Written now, so that nothing kept of the users is used from here on (see UserChanges)
        users.saveAndFlush(user);
    }

    /**
     * Refuses unless the actor is an admin who may change the user: never a superadmin (they are named in the
     * configuration) or themselves, and an admin only as a superadmin.
     */
    void requireMayChange(Actor actor, AppUser user) {
        requireAdmin(actor);
        if (isSuperadmin(user)) {
            throw Errors.badRequest("Superadmins are set in the configuration, not here");
        }
        if (user.getId().equals(actor.userId())) {
            throw Errors.badRequest("You cannot change your own account");
        }
        if (user.isAdmin() && actor.role() != ServerRole.SUPERADMIN) {
            throw Errors.forbidden("Only a superadmin can change an admin");
        }
    }

    /**
     * Refuses a change of status chosen for a user whose status is no longer the one shown then, unless it already is
     * the one asked for: another admin has changed it meanwhile, and the caller looks again first.
     */
    private static void requireStillAsShown(AppUser user, UpdateUserRequest request) {
        UserStatus now = user.getStatus();
        if (request.shownStatus() == null || now == request.shownStatus() || now == request.status()) {
            return;
        }
        throw Errors.conflict(now == UserStatus.BLOCKED
                ? user.getDisplayName() + " has been blocked meanwhile, and stays blocked"
                : "The status of " + user.getDisplayName() + " has changed meanwhile, and stays as it is now");
    }

    /**
     * The user, if the actor may delete their account (see AccessControl.md): anyone their own, an admin another
     * user's, and only a superadmin an admin's. Nobody deletes a superadmin's (they are named in the configuration),
     * and an admin deletes their own as anyone does, not on the Users page ({@code own} false). 404 when there is no
     * such user.
     */
    @Transactional(readOnly = true)
    public AppUser requireMayDelete(Actor actor, UUID userId, boolean own) {
        if (actor == null || userId == null) {
            throw Errors.unauthorized("Sign in first");
        }
        if (own != userId.equals(actor.userId())) {
            throw Errors.badRequest(own ? "That is not your account"
                    : "Delete your own account on the home page");
        }
        if (!own) {
            requireAdmin(actor);
        }
        AppUser user = user(userId);
        if (isSuperadmin(user) || own && actor.role() == ServerRole.SUPERADMIN) {
            throw Errors.badRequest("Superadmins are set in the configuration, and cannot be deleted");
        }
        if (!own && user.isAdmin() && actor.role() != ServerRole.SUPERADMIN) {
            throw Errors.forbidden("Only a superadmin can delete an admin");
        }
        return user;
    }

    /** The ways the user signs in. */
    @Transactional(readOnly = true)
    public List<UserIdentity> identitiesOf(UUID userId) {
        return identities.findByUserIdIn(List.of(userId));
    }

    /**
     * A deletion under way: whether it is the user's own, their status before it blocked them, how many times they had
     * been blocked with that, and their ways to sign in.
     */
    public record DeletionStarted(boolean own, UserStatus before, int timesBlocked, List<UserIdentity> ways) {
    }

    /**
     * The first step of deleting an account, by the actor who may ({@link #requireMayDelete}): blocks the user, so that
     * nobody signs in to it, creates or joins a campaign with it, or uses a login made before, while the rest is
     * deleted. Unlike an admin's block it leaves whether they are an admin and their ways to sign in, as they may be
     * let back in ({@link #deletionFailed}). A user blocked at the same moment does not delete their own account.
     */
    public DeletionStarted startDeletion(Actor actor, UUID userId, boolean own) {
        if (userId != null) {
            // Locked before it is read, as for a block: a sign-in or a change at the same moment is over, or waits. Not
            // against what is being saved as theirs, which could hold the block up: the last step waits for that
            users.findLockedById(userId);
        }
        AppUser user = requireMayDelete(actor, userId, own);
        if (own && isBlocked(user)) {
            throw Errors.forbidden("This account is blocked");
        }
        UserStatus before = user.getStatus();
        user.setStatus(UserStatus.BLOCKED);
        user.setTimesBlocked(user.getTimesBlocked() + 1);
        users.save(user);
        return new DeletionStarted(own, before, user.getTimesBlocked(),
                identities.findByUserIdIn(List.of(user.getId())));
    }

    /**
     * Gives a user whose own deletion failed back the status they had before it, so that they can sign in again and
     * delete the rest. Not when anybody has changed it or blocked them since: that stands. One an admin was deleting
     * stays blocked. The sign-ins and logins from before the deletion do not come back.
     */
    public void deletionFailed(UUID userId, DeletionStarted started) {
        if (!started.own()) {
            return;
        }
        users.findLockedById(userId)
                .filter(user -> user.getStatus() == UserStatus.BLOCKED
                        && user.getTimesBlocked() == started.timesBlocked())
                .ifPresent(user -> {
                    user.setStatus(started.before());
                    users.save(user);
                });
    }

    /**
     * Deletes the user, with their ways to sign in, once {@link AccountDeletion} has taken them out of every campaign
     * and deleted what they own; false, with nothing deleted, when they have something again, which a request let in
     * before the deletion started may have made. Gone already is no error: a deletion tried again finishes. Refused for
     * a user's own deletion when an admin has blocked them since it started: the block stands.
     */
    public boolean delete(UUID userId, DeletionStarted started) {
        // Locked first, so that nothing is saved as theirs between the look at what is left and their end
        if (users.lockFully(userId).isEmpty()) {
            return true;
        }
        AppUser user = user(userId);
        if (started.own() && user.getTimesBlocked() != started.timesBlocked()) {
            throw Errors.forbidden("This account is blocked");
        }
        if (users.hasAnythingLeft(userId, GeneratorOwner.ofUser(userId))) {
            return false;
        }
        identities.deleteAll(identities.findByUserIdIn(List.of(userId)));
        users.delete(user);
        events.publishEvent(new AccountDeleted(userId));
        return true;
    }

    /**
     * For something about to become the user's, in the transaction that saves it: refused when they are blocked, as
     * they are while their account is deleted, or gone. Until that transaction ends no deletion of theirs ends, so the
     * last step of one that started meanwhile finds it. Refused (429) when a change of the user's takes longer than
     * {@link #RENAME_WAITS}, as in {@link #nameForNewPlace}.
     */
    public void requireMayReceive(UUID userId) {
        users.waitForLocksAtMost(RENAME_WAITS);
        if (waitingShortly(() -> users.holdFromDeletion(userId)).isEmpty() || isBlocked(userId)) {
            throw Errors.conflict("That account is blocked or being deleted");
        }
    }

    /**
     * The user's display name for a place in a campaign that is about to become theirs, in the transaction that saves
     * the place; empty when they are gone. Until that transaction ends no new display name of theirs is saved, so a
     * rename either is over and its name is given here, or finds the place and renames it too. Refused (429) when one
     * takes longer than {@link #RENAME_WAITS}: whoever waits has the campaign's turn.
     */
    public Optional<String> nameForNewPlace(UUID userId) {
        users.waitForLocksAtMost(RENAME_WAITS);
        return waitingShortly(() -> users.holdDisplayName(userId));
    }

    /**
     * The users a campaign can be given to: the approved ones and the superadmins, by display name, as the Users page
     * shows them. For a caller who has checked that the actor is an admin (see AccessControl.md).
     */
    @Transactional(readOnly = true)
    public @NonNull List<AdminUserDto> approvedUsers() {
        List<AppUser> all = users.findAll();
        List<AppUser> approved = directory.read(lookup -> all.stream().filter(user -> isApproved(user, lookup))
                .sorted(Comparator.comparing(AppUser::getDisplayName, String.CASE_INSENSITIVE_ORDER))
                .toList());
        return dtos(approved);
    }

    /** Refuses (404) a user who is not approved, or gone: one of {@link #approvedUsers} until a moment ago. */
    @Transactional(readOnly = true)
    public void requireApproved(UUID userId) {
        if (users.findById(userId).filter(this::isApproved).isEmpty()) {
            throw Errors.notFound("That user is not approved any more");
        }
    }

    /** Whether the user may have campaigns of their own: approved by an admin, or a superadmin; not one blocked. */
    public boolean mayHost(UUID userId) {
        return directory.read(lookup -> lookup.user(userId)
                .map(user -> isApproved(user, lookup)).orElse(false));
    }

    /**
     * Refuses (403) the owner of a campaign, {@code ownerUserId}, while they wait for an admin's approval, as one an
     * admin has set back to pending does: they run their campaign, but do not do {@code what} ("delete the campaign").
     * Nobody waits where nobody signs in. For a caller who has checked that it is the owner who asks.
     */
    public void requireApprovedOwner(@Nullable UUID ownerUserId, String what) {
        if (approvalNeeded() && ownerUserId != null && !mayHost(ownerUserId)) {
            throw Authorization.waitsForApproval(what);
        }
    }

    /** Whether users need an admin's approval to run games of their own: not where nobody signs in. */
    boolean approvalNeeded() {
        return auth.requireSignIn();
    }

    private boolean isApproved(AppUser user) {
        return isApproved(user, directory.stored());
    }

    /** Approved by an admin, or a superadmin, whichever of their ways to sign in has the superadmin's email. */
    private boolean isApproved(AppUser user, UserDirectory.Lookup lookup) {
        return user.getStatus() == UserStatus.APPROVED || isSuperadmin(user, lookup);
    }

    /** The user of the id; 404 when there is none. */
    private @NonNull AppUser user(UUID userId) {
        return users.findById(userId).orElseThrow(() -> Errors.notFound("No such user"));
    }

    private static void requireAdmin(@Nullable Actor actor) {
        Authorization.requireUserAdmin(actor == null ? null : actor.role());
    }

    /** The user as the Users page shows them, with their ways to sign in ({@code theirs}). */
    private @NonNull AdminUserDto dto(AppUser user, List<UserIdentity> theirs) {
        return new AdminUserDto(user.getId(), user.getDisplayName(), user.getEmail(), user.getName(), user.getStatus(),
                user.isAdmin(), isSuperadmin(user, theirs), user.getCreatedAt(), user.getLastSignedInAt(),
                theirs.stream().map(identity -> identity.getProvider().name()).toList());
    }

    /**
     * Whether the user is a superadmin from the configuration, for what may never be done to one (blocking, deleting):
     * their email is one there, or so is the verified email of any of their ways to sign in. Each sign-in makes its
     * verified email the user's, so a superadmin who last signed in another way, with another address, would otherwise
     * pass for anybody.
     */
    private boolean isSuperadmin(AppUser user) {
        return isSuperadmin(user, directory.stored());
    }

    private boolean isSuperadmin(AppUser user, UserDirectory.Lookup lookup) {
        return isSuperadmin(user, lookup.waysOf(user.getId()));
    }

    boolean isSuperadmin(AppUser user, List<UserIdentity> theirs) {
        return isSuperadmin(user.getEmail(), theirs);
    }

    /** Whether a user with the email and ways to sign in is a superadmin. */
    boolean isSuperadmin(@Nullable String email, List<UserIdentity> theirs) {
        return auth.isSuperadmin(email) || theirs.stream()
                .anyMatch(identity -> identity.isEmailVerified() && auth.isSuperadmin(identity.getEmail()));
    }

    /**
     * Whether the user is blocked now; a superadmin from the configuration never is. Their campaign logins stop
     * working at once (see AccessControl.md).
     */
    @Transactional(readOnly = true)
    public boolean isBlocked(UUID userId) {
        return directory.read(lookup -> lookup.user(userId).map(user -> isBlocked(user, lookup)).orElse(false));
    }

    private boolean isBlocked(AppUser user) {
        return isBlocked(user, directory.stored());
    }

    private boolean isBlocked(AppUser user, UserDirectory.Lookup lookup) {
        return user.getStatus() == UserStatus.BLOCKED && !isSuperadmin(user, lookup);
    }

    /**
     * How many times each of the users has been blocked, as a campaign login of theirs made now is kept with, and as
     * one counts only while it is still so ({@link AppUser#getTimesBlocked}): {@link #NEVER_COUNTS} for one blocked
     * now. Users who do not exist (any more) are left out.
     */
    @Transactional(readOnly = true)
    public Map<UUID, Integer> timesBlocked(Collection<UUID> userIds) {
        return userIds.isEmpty() ? Map.of() : directory.read(lookup -> lookup.users(userIds).stream()
                .collect(Collectors.toMap(AppUser::getId,
                        user -> isBlocked(user, lookup) ? NEVER_COUNTS : user.getTimesBlocked())));
    }

    /** What the campaign logins of each of the users are checked against; users who do not exist are left out. */
    @Transactional(readOnly = true)
    public Map<UUID, LoginsOf> loginsOf(Collection<UUID> userIds) {
        return userIds.isEmpty() ? Map.of() : directory.read(lookup -> lookup.users(userIds).stream()
                .collect(Collectors.toMap(AppUser::getId, user -> new LoginsOf(
                        isBlocked(user, lookup) ? NEVER_COUNTS : user.getTimesBlocked(),
                        lookup.waysOf(user.getId()).stream().map(UserIdentity::getId).collect(Collectors.toSet())))));
    }

    /** The id of the way to sign in that the account is; empty when it is nobody's. */
    @Transactional(readOnly = true)
    public Optional<UUID> wayOf(Account account) {
        return directory.read(lookup -> lookup.way(account.provider(), account.subject())).map(UserIdentity::getId);
    }

    /** The name the user is shown by, which has passed the checks of {@link DisplayNames}. */
    @Transactional(readOnly = true)
    public Optional<String> displayNameOf(UUID userId) {
        return directory.read(lookup -> lookup.user(userId)).map(AppUser::getDisplayName)
                .filter(name -> !name.isBlank());
    }

    /** The user of the account, unless they have never signed in or are blocked. */
    @Transactional(readOnly = true)
    public @NonNull Optional<AppUser> userOf(Account account) {
        return Optional.ofNullable(signInOf(account).user());
    }

    /**
     * The account's user and what it may do now (as {@link #userOf} and {@link #roleOf}), with the user read once: for
     * a request that needs both.
     */
    @Transactional(readOnly = true)
    public @NonNull SignIn signInOf(Account account) {
        return directory.read(lookup -> {
            AppUser user = lookup.way(account.provider(), account.subject())
                    .flatMap(identity -> lookup.user(identity.getUserId()))
                    .orElse(null);
            ServerRole role = isSuperadmin(account) ? ServerRole.SUPERADMIN
                    : user == null ? ServerRole.PENDING
                    : roleOf(user);
            return new SignIn(role == ServerRole.BLOCKED ? null : user, role);
        });
    }

    /**
     * What the account may do now; PENDING for an account that has not signed in yet (and is no superadmin). A user
     * whose verified email is a superadmin's is one, whichever way they signed in.
     */
    @Transactional(readOnly = true)
    public ServerRole roleOf(Account account) {
        return directory.read(lookup -> roleOf(account, lookup));
    }

    private ServerRole roleOf(Account account, UserDirectory.Lookup lookup) {
        if (isSuperadmin(account)) {
            return ServerRole.SUPERADMIN;
        }
        return lookup.way(account.provider(), account.subject())
                .flatMap(identity -> lookup.user(identity.getUserId()))
                .map(this::roleOf)
                .orElse(ServerRole.PENDING);
    }

    /** What a user who has signed in may do now. */
    private ServerRole roleOf(AppUser user) {
        return auth.isSuperadmin(user.getEmail()) ? ServerRole.SUPERADMIN : switch (user.getStatus()) {
            case BLOCKED -> ServerRole.BLOCKED;
            case PENDING -> ServerRole.PENDING;
            case APPROVED -> user.isAdmin() ? ServerRole.ADMIN : ServerRole.USER;
        };
    }

    /**
     * Whether the account is a superadmin's: its email is in the configuration, and the provider it signed in with
     * has verified that the account holds that email (so nobody can claim a superadmin's address).
     */
    private boolean isSuperadmin(Account account) {
        return account.emailVerified() && auth.isSuperadmin(account.email());
    }

    /** The email as it is kept ({@link RrpgAuthProperties#key}); null for none. */
    static @Nullable String normalized(@Nullable String email) {
        String trimmed = email == null ? "" : RrpgAuthProperties.key(email);
        return trimmed.isEmpty() ? null : trimmed;
    }
}
