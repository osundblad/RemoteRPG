package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.SignInProvider;

import java.time.Instant;
import java.util.UUID;

/**
 * One of the ways a user signs in, as they (or an admin) see it, and what removing it would do (see AccessControl.md):
 * the name and email its provider last gave (either may be null) and whether the provider verified the email, when it
 * was added, whether it is the one the asking browser is signed in with ({@code current}), and whether they may remove
 * it now ({@code removal}), else when at the earliest, if it has to wait for that ({@code removableAt}, otherwise null).
 * {@code boardOpen} tells that a board is open on a device signed in with it. The account's email is
 * {@code emailAfter} once it is removed (null for none), when {@code emailChanges}. {@code sameEmailAs} is the provider
 * of another way with the same verified email, by which signing in with this one later adds it again; null for none.
 * {@code endsSignUpMessages} tells that an admin gets no more messages about new accounts and the
 * database once it is removed.
 */
public record SignInWayDto(UUID id, SignInProvider provider, @Nullable String name, @Nullable String email,
                           boolean emailVerified, Instant addedAt, boolean current, Removal removal,
                           @Nullable Instant removableAt, boolean boardOpen, boolean emailChanges, @Nullable String emailAfter,
                           @Nullable SignInProvider sameEmailAs, boolean endsSignUpMessages) {

    /** Whether the way to sign in may be removed by who asks. */
    public enum Removal {
        /** It may, now. */
        ALLOWED,
        /** Only just after signing in with it: it is the one in use, or older than that one. */
        SIGN_IN_AGAIN,
        /** Not yet, not even just after signing in with it: the others were added too short a while ago. */
        WAIT,
        /** It is the only one, which stays. */
        LAST,
        /** The user would be no superadmin without it: by its email, or by one no other way of theirs has verified. */
        SUPERADMIN
    }
}
