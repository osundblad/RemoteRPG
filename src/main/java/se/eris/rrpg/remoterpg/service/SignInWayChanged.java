package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

/**
 * A way to sign in was added to a user who had one, or removed: published as it is, and heard once it is committed
 * ({@link SignInNotices}). It holds what is told of it and where, as one that is removed is gone by then.
 *
 * @param provider       of the one added or removed
 * @param sameProvider   whether the user has another of that provider
 * @param now            the providers of those the user has since, the oldest first, as often as they have each
 * @param addedByItsEmail whether signing in with the one removed adds it again, as another has its verified email
 * @param about          the user, for how many emails are sent of it
 * @param told           where the user reads of it: with the ways they had before, the one removed left out
 * @param own            where whoever has the one added or removed reads, when that is nowhere the user does
 */
public record SignInWayChanged(UUID userId, Kind kind, SignInProvider provider, boolean sameProvider,
                               List<SignInProvider> now, boolean addedByItsEmail, MailMessages.About about,
                               List<Contact> told, List<Contact> own) {

    /** What happened to it. */
    public enum Kind {
        ADDED, REMOVED, REMOVED_BY_ADMIN
    }

    /**
     * Where somebody who signs in is written to: a Telegram chat, or an email address ({@code provider} is of the way
     * it was first found with, and {@code since} when the oldest one read there was added).
     */
    public record Contact(boolean telegram, String address, SignInProvider provider, Instant since) {

        /** Whether both lead to the same place. */
        boolean same(Contact other) {
            return telegram == other.telegram && address.equals(other.address);
        }

        private static Stream<Contact> of(UserIdentity way) {
            if (way.getProvider() == SignInProvider.TELEGRAM) {
                return Stream.of(new Contact(true, way.getSubject(), way.getProvider(), way.getCreatedAt()));
            }
            // One not verified may be anybody's
            return way.isEmailVerified() && way.getEmail() != null
                    ? Stream.of(new Contact(false, way.getEmail(), way.getProvider(), way.getCreatedAt()))
                    : Stream.empty();
        }
    }

    /** The most places one change is told: those of the oldest ways. */
    static final int MOST_CONTACTS = 5;

    /** One was added; {@code before} are those the user had, the oldest first. */
    static @NonNull SignInWayChanged added(UserIdentity way, List<UserIdentity> before,
                                           MailMessages.About about) {
        List<Contact> told = contacts(before);
        return new SignInWayChanged(way.getUserId(), Kind.ADDED, way.getProvider(), hasSame(way, before),
                providers(Stream.concat(before.stream(), Stream.of(way))), false, about, told,
                own(way, told));
    }

    /** One was removed; {@code left} are the others, the oldest first. */
    static @NonNull SignInWayChanged removed(UserIdentity way, List<UserIdentity> left, boolean byAdmin,
                                             boolean addedByItsEmail, MailMessages.About about) {
        // Where the one removed is read too, that is as old as it was
        List<Contact> told = contacts(left).stream().map(contact -> Contact.of(way).filter(contact::same)
                .filter(gone -> gone.since().isBefore(contact.since())).findFirst().orElse(contact)).toList();
        return new SignInWayChanged(way.getUserId(), byAdmin ? Kind.REMOVED_BY_ADMIN : Kind.REMOVED,
                way.getProvider(), hasSame(way, left), providers(left.stream()), addedByItsEmail, about,
                told, own(way, told));
    }

    private static List<Contact> own(UserIdentity way, List<Contact> told) {
        return Contact.of(way).filter(contact -> told.stream().noneMatch(contact::same)).toList();
    }

    private static boolean hasSame(UserIdentity way, Collection<UserIdentity> others) {
        return others.stream().anyMatch(other -> other.getProvider() == way.getProvider());
    }

    private static List<SignInProvider> providers(Stream<UserIdentity> ways) {
        return ways.map(UserIdentity::getProvider).toList();
    }

    private static List<Contact> contacts(List<UserIdentity> ways) {
        List<Contact> found = new ArrayList<>();
        ways.stream().flatMap(Contact::of)
                .filter(contact -> found.size() < MOST_CONTACTS && found.stream().noneMatch(contact::same))
                .forEach(found::add);
        return List.copyOf(found);
    }
}
