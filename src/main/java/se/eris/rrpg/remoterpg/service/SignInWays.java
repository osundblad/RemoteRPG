package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.dto.SignInWayDto;
import se.eris.rrpg.remoterpg.dto.SignInWayDto.Removal;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * The ways a user signs in, listed and removed (see AccessControl.md), by the user or by an admin for them. At least
 * one always stays. A user removes one only from a browser signed in with it or with an older one, and the one it is
 * signed in with only just after signing in with it: so somebody who got at a signed-in browser and added a way of
 * their own cannot remove the owner's with it. An admin removes any but the last, for a user who can no longer sign in
 * with an old one; whether it is that user who asks is the admin's to know. Whoever removes one signs out the browsers
 * signed in with it, once this is committed ({@link se.eris.rrpg.remoterpg.web.SignInRemoval}).
 */
@Slf4j
@Service
@Transactional
public class SignInWays {

    private final Users access;
    private final AppUserRepository users;
    private final UserIdentityRepository identities;

    public SignInWays(Users access, AppUserRepository users, UserIdentityRepository identities) {
        this.access = access;
        this.users = users;
        this.identities = identities;
    }

    /**
     * The sign-in a user asks with: the account the browser is signed in with, and when it signed in, if just now
     * ({@code justNow}; null when it was a while ago).
     */
    public record SignedInWith(Users.Account account, @Nullable Instant justNow) {
    }

    /** The user's own ways to sign in, the oldest first; {@code boardOpen} says whether a board is open with one. */
    @Transactional(readOnly = true)
    public @NonNull List<SignInWayDto> own(UUID userId, SignedInWith with, Predicate<UUID> boardOpen) {
        AppUser user = users.findById(userId).orElseThrow(SignInWays::signedOut);
        return list(user, with, boardOpen);
    }

    /** A user's ways to sign in, the oldest first, for an admin who may change them (see {@link #removeFor}). */
    @Transactional(readOnly = true)
    public @NonNull List<SignInWayDto> of(Users.Actor admin, UUID userId, Predicate<UUID> boardOpen) {
        AppUser user = users.findById(userId).orElseThrow(() -> Errors.notFound("No such user"));
        access.requireMayChange(admin, user);
        return list(user, null, boardOpen);
    }

    /**
     * Removes one of the user's own ways to sign in, asked by a browser signed in as {@code with}. Empty when it is
     * gone already.
     */
    public @NonNull Optional<UserIdentity> removeOwn(UUID userId, SignedInWith with, UUID wayId) {
        // Locked, as for a block: a sign-in or another removal at the same moment is over, or waits
        AppUser user = users.findLockedById(userId).orElseThrow(SignInWays::signedOut);
        return remove(user, with, wayId);
    }

    /**
     * Removes one of a user's ways to sign in, by an admin: never a superadmin's or the admin's own, and an admin's
     * only by a superadmin. Empty when it is gone already.
     */
    public @NonNull Optional<UserIdentity> removeFor(Users.Actor admin, UUID userId, UUID wayId) {
        AppUser user = users.findLockedById(userId).orElseThrow(() -> Errors.notFound("No such user"));
        access.requireMayChange(admin, user);
        Optional<UserIdentity> removed = remove(user, null, wayId);
        removed.ifPresent(way -> log.info("Admin {} removed a way to sign in ({}) from user {}", admin.userId(),
                way.getProvider(), userId));
        return removed;
    }

    private Optional<UserIdentity> remove(AppUser user, @Nullable SignedInWith with, UUID wayId) {
        List<UserIdentity> ways = waysOf(user);
        UserIdentity current = currentOf(ways, with);
        UserIdentity way = ways.stream().filter(one -> one.getId().equals(wayId)).findFirst().orElse(null);
        if (way == null) {
            return Optional.empty();
        }
        switch (removal(user, ways, way, current, with)) {
            case ALLOWED -> {
                user.setEmail(emailWithout(user, ways, way));
                identities.delete(way);
                users.saveAndFlush(user);
            }
            case SIGN_IN_AGAIN -> throw Errors.conflict("Sign in with it again first, then remove it within "
                    + "10 minutes.");
            case LAST -> throw Errors.conflict("It is the only way to sign in, so it stays.");
            case SUPERADMIN -> throw Errors.conflict("It can't be removed: the superadmin role comes from its email.");
        }
        return Optional.of(way);
    }

    private List<SignInWayDto> list(AppUser user, @Nullable SignedInWith with, Predicate<UUID> boardOpen) {
        List<UserIdentity> ways = waysOf(user);
        UserIdentity current = currentOf(ways, with);
        return ways.stream().map(way -> {
            String emailAfter = emailWithout(user, ways, way);
            return new SignInWayDto(way.getId(), way.getProvider(), shownName(way), way.getEmail(),
                    way.isEmailVerified(), way.getCreatedAt(), way == current,
                    removal(user, ways, way, current, with), boardOpen.test(way.getId()),
                    !Objects.equals(emailAfter, user.getEmail()), emailAfter,
                    sameEmail(ways, way).map(UserIdentity::getProvider).orElse(null),
                    endsSignUpMessages(user, ways, way));
        }).toList();
    }

    /** Whether the way may be removed: by the user from the browser signed in with {@code current}, or by an admin. */
    private Removal removal(AppUser user, List<UserIdentity> ways, UserIdentity way, @Nullable UserIdentity current,
                            @Nullable SignedInWith with) {
        if (ways.size() == 1) {
            return Removal.LAST;
        }
        if (access.isSuperadmin(user, ways)
                && !access.isSuperadmin(emailWithout(user, ways, way), without(ways, way))) {
            return Removal.SUPERADMIN;
        }
        if (with == null || current == null) {
            return Removal.ALLOWED; // an admin, asking for a user: currentOf refuses a user without a way of theirs
        }
        boolean allowed = way == current ? mayRemoveCurrent(ways, way, with.justNow())
                : Users.OLDEST_FIRST.compare(way, current) > 0;
        return allowed ? Removal.ALLOWED : Removal.SIGN_IN_AGAIN;
    }

    /**
     * Whether the way the browser is signed in with may go: just after signing in with it, and only when another was
     * there by then. One added since came from a browser signed in already, perhaps not by its owner, who would be
     * locked out by it.
     */
    private static boolean mayRemoveCurrent(List<UserIdentity> ways, UserIdentity current, @Nullable Instant justNow) {
        return justNow != null
                && without(ways, current).stream().anyMatch(other -> other.getCreatedAt().isBefore(justNow));
    }

    private List<UserIdentity> waysOf(AppUser user) {
        return identities.findByUserIdIn(List.of(user.getId())).stream().sorted(Users.OLDEST_FIRST).toList();
    }

    /**
     * The way the asking browser is signed in with; null for an admin asking for a user. 401 when it is none of the
     * user's: it was removed since the request was let in.
     */
    private static @Nullable UserIdentity currentOf(List<UserIdentity> ways, @Nullable SignedInWith with) {
        return with == null ? null : ways.stream()
                .filter(way -> way.getProvider() == with.account().provider()
                        && way.getSubject().equals(with.account().subject()))
                .findFirst().orElseThrow(SignInWays::signedOut);
    }

    private static List<UserIdentity> without(List<UserIdentity> ways, UserIdentity way) {
        return ways.stream().filter(one -> one != way).toList();
    }

    /** Another of the ways with the same verified email, by which this one would be added again. */
    private static Optional<UserIdentity> sameEmail(List<UserIdentity> ways, UserIdentity way) {
        return !way.isEmailVerified() || way.getEmail() == null ? Optional.empty() : without(ways, way).stream()
                .filter(other -> other.isEmailVerified() && way.getEmail().equals(other.getEmail()))
                .findFirst();
    }

    /**
     * The user's email once the way is gone: the same while one that is left has it verified, whatever the one removed
     * has now (its account may have changed its email since it gave the user theirs); otherwise that of the oldest way
     * left with an email its provider verified, or none. A sign-in with the user's email is theirs, so none may stay
     * that no way of theirs has.
     */
    private static @Nullable String emailWithout(AppUser user, List<UserIdentity> ways, UserIdentity way) {
        List<UserIdentity> left = without(ways, way);
        if (user.getEmail() != null && left.stream().anyMatch(one ->
                one.isEmailVerified() && user.getEmail().equals(one.getEmail()))) {
            return user.getEmail();
        }
        return left.stream().filter(UserIdentity::isEmailVerified).map(UserIdentity::getEmail)
                .filter(Objects::nonNull).findFirst().orElse(null);
    }

    /** The name the provider gave, shown as the app shows names: without what does not show or turns the text round. */
    private static @Nullable String shownName(UserIdentity way) {
        String name = DisplayNames.tidied(way.getName());
        return name.isEmpty() ? null : name;
    }

    /** Whether the user is an admin whose only Telegram account it is, where the bot tells them of new accounts. */
    private boolean endsSignUpMessages(AppUser user, List<UserIdentity> ways, UserIdentity way) {
        return way.getProvider() == SignInProvider.TELEGRAM && access.isAdmin(user)
                && without(ways, way).stream().noneMatch(other -> other.getProvider() == SignInProvider.TELEGRAM);
    }

    private static RuntimeException signedOut() {
        return Errors.unauthorized("Sign in first");
    }
}
