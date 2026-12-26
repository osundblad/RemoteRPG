package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.service.SignInWayChanged.Contact;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Tells users that a way to sign in was added to their account or removed from it (see AccessControl.md), so that they
 * learn of one they did not add themselves: on Telegram ({@link TelegramMessages}) and by email ({@link MailMessages}),
 * at the accounts that could sign in before the change. One just added is not told, and is named by its provider only,
 * as its name is of its owner's choosing.
 * <p>
 * The first change is told at once. Those within {@link #GAP} of it wait and are told together, and from the
 * {@link #OFTEN}th message of a day on those within {@link #LONG_GAP}. So nobody is sent many, and none is left out of
 * the messages, however many somebody makes to hide one: only so many are added in a day
 * ({@link Users#MOST_ADDED_A_DAY}), and so removed again. Each says when it was so, as one that could not be sent is
 * tried again later. A restart forgets those waiting.
 */
@Component
public class SignInNotices {

    static final Duration GAP = Duration.ofMinutes(5);
    static final Duration LONG_GAP = Duration.ofHours(1);
    static final int OFTEN = 5;
    private static final Duration DAY = Duration.ofDays(1);

    /** How long what is known of a user is kept: past the last attempt to send a message. */
    private static final Duration KEPT = Duration.ofDays(2);
    /**
     * How long a way was there for the news that it is gone to have places of its own among the day's emails
     * ({@link MailLimit}): so nobody uses those up with ways added and removed for it, as a user has only so many at a
     * time ({@link Users#MOST_WAYS}).
     */
    private static final Duration THERE_FOR_SOME_TIME = Duration.ofDays(1);
    private static final DateTimeFormatter TIME =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm", Locale.ROOT).withZone(ZoneOffset.UTC);

    static final String SUBJECT = "A change to how you sign in to RemoteRPG";
    private static final String NOTHING_TO_DO = " If this was you, there is nothing to do.";
    private static final String ASK = "tell an admin or your Game Master.";

    /** What is kept of a user: when they were told in the last day, and the changes they have not been told of yet. */
    private static final class Told {
        private final Deque<Instant> at = new ArrayDeque<>();
        private final List<SignInWayChanged> waiting = new ArrayList<>();
        private Instant last = Instant.MIN;
        /** Whether their account was deleted: read as a message is tried again, on another thread. */
        private volatile boolean deleted;

        private boolean isDue(Instant now) {
            while (!at.isEmpty() && !at.getFirst().isAfter(now.minus(DAY))) {
                at.removeFirst();
            }
            return !waiting.isEmpty() && (at.isEmpty()
                    || !now.isBefore(at.getLast().plus(at.size() < OFTEN ? GAP : LONG_GAP)));
        }

        private Batch take(Instant now) {
            Batch taken = new Batch(this, List.copyOf(waiting), now);
            waiting.clear();
            at.addLast(now);
            last = now;
            return taken;
        }
    }

    /** The changes a user is told of together, and when. */
    private record Batch(Told user, List<SignInWayChanged> changes, Instant at) {
    }

    private final TelegramMessages telegram;
    private final MailMessages mail;
    private final String publicUrl;
    private final Clock clock;
    /** By user; one told of nothing for {@link #KEPT} is not kept. */
    private final Map<UUID, Told> users = new HashMap<>();

    @Autowired
    public SignInNotices(TelegramMessages telegram, MailMessages mail,
                         @Value("${rrpg.public-url:}") String publicUrl) {
        this(telegram, mail, publicUrl, Clock.systemUTC());
    }

    SignInNotices(TelegramMessages telegram, MailMessages mail, String publicUrl, Clock clock) {
        this.telegram = telegram;
        this.mail = mail;
        this.publicUrl = publicUrl == null ? "" : publicUrl.strip().replaceAll("/+$", "");
        this.clock = clock;
    }

    /** Tells of the change once it is committed: at once, or with others soon after ({@link #tellWaiting}). */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void changed(SignInWayChanged change) {
        if (telegram.enabled() || mail.enabled()) {
            offer(change).ifPresent(this::tell);
        }
    }

    /** A user whose account was deleted is told of nothing more, not by a message tried again either. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void accountDeleted(Users.AccountDeleted deleted) {
        synchronized (users) {
            Told told = users.remove(deleted.userId());
            if (told != null) {
                told.deleted = true;
            }
        }
    }

    /** Tells of the changes that have waited long enough. */
    @Scheduled(fixedDelay = 30_000)
    public void tellWaiting() {
        due().forEach(this::tell);
    }

    private Optional<Batch> offer(SignInWayChanged change) {
        Instant now = clock.instant();
        synchronized (users) {
            Told told = users.computeIfAbsent(change.userId(), _ -> new Told());
            told.waiting.add(change);
            return told.isDue(now) ? Optional.of(told.take(now)) : Optional.empty();
        }
    }

    private List<Batch> due() {
        Instant now = clock.instant();
        synchronized (users) {
            List<Batch> due = users.values().stream()
                    .filter(told -> told.isDue(now)).map(told -> told.take(now)).toList();
            users.values().removeIf(told -> told.waiting.isEmpty() && told.last.isBefore(now.minus(KEPT)));
            return due;
        }
    }

    /**
     * Sends each of the places concerned one message, of the changes to be told there: that of the oldest way first,
     * also when it is the one removed, as there may not be room for an email to each ({@link MailLimit}), and somebody
     * else may have added the later ones.
     */
    private void tell(Batch batch) {
        List<Contact> contacts = new ArrayList<>();
        BooleanSupplier wanted = () -> !batch.user().deleted;
        batch.changes().stream().flatMap(change -> Stream.concat(change.told().stream(), change.own().stream()))
                .sorted(Comparator.comparing(Contact::since))
                .filter(contact -> contacts.stream().noneMatch(contact::same))
                .forEach(contacts::add);
        boolean mailed = false;
        for (Contact contact : contacts) {
            String told = text(contact, batch.changes());
            if (told == null) {
                continue;
            }
            String text = told + "\n\nAs of " + TIME.format(batch.at()) + " UTC.";
            if (contact.telegram()) {
                telegram.send(contact.address(), text, wanted);
            } else {
                mail.send(contact.address(), SUBJECT, text, about(contact, batch, !mailed), wanted);
                mailed = true;
            }
        }
    }

    /**
     * Whom the email to the contact is about; it tells of a way that was added when any change told there does. That a
     * way is gone counts as such only when it was there for a day ({@link #THERE_FOR_SOME_TIME}).
     */
    private static MailMessages.About about(Contact contact, Batch batch, boolean toOldest) {
        List<SignInWayChanged> changes = batch.changes();
        MailMessages.About user = changes.getLast().about();
        Contact gone = gone(contact, changes);
        return new MailMessages.About(user.userId(), user.approved(), user.since(),
                theirs(contact, changes).stream().anyMatch(change -> change.about().added()), toOldest,
                gone != null && gone.since().isBefore(batch.at().minus(THERE_FOR_SOME_TIME)));
    }

    /**
     * The contact as the way read there has it that was removed last, as it may be of an older one with the same
     * address; null when none was, or one was added again since.
     */
    private static @Nullable Contact gone(Contact contact, List<SignInWayChanged> changes) {
        return changes.stream().filter(change -> isOwn(contact, change)).reduce((_, last) -> last)
                .filter(change -> change.kind() != SignInWayChanged.Kind.ADDED)
                .map(change -> change.own().getFirst()).orElse(null);
    }

    /** The changes told at the contact as the user's: not those of the way that is read there itself. */
    private static List<SignInWayChanged> theirs(Contact contact, List<SignInWayChanged> changes) {
        return changes.stream().filter(change -> !isOwn(contact, change)
                && change.told().stream().anyMatch(contact::same)).toList();
    }

    private static boolean isOwn(Contact contact, SignInWayChanged change) {
        return change.own().stream().anyMatch(contact::same);
    }

    /**
     * What is told at one place. Where a way that was removed is read, only what came before that, and that it was: it
     * may be somebody else's, whom the rest does not concern. Null when there is nothing to tell there: one that was
     * added is not told so itself.
     */
    private @Nullable String text(Contact contact, List<SignInWayChanged> changes) {
        List<SignInWayChanged> theirs = theirs(contact, changes);
        Contact gone = gone(contact, changes);
        if (theirs.isEmpty()) {
            return gone != null ? ownText(gone) : null;
        }
        String text = theirs.size() == 1 ? text(theirs.getFirst()) : text(theirs);
        return gone != null ? text + "\n\nSince then: " + ownText(gone) : text;
    }

    private String text(SignInWayChanged change) {
        String who = change.provider().label();
        String others = change.now().stream().distinct().map(SignInProvider::label).collect(Collectors.joining(" or "));
        return switch (change.kind()) {
            case ADDED -> (change.sameProvider() ? "Another " + who + " account" : who)
                    + " can now sign in to your RemoteRPG account." + NOTHING_TO_DO
                    + "\n\nNot you? Remove it " + where()
                    + "\nSign in with one you had before, not with the new one.";
            case REMOVED -> one(change) + " can no longer sign in to your RemoteRPG account. Devices signed in with it "
                    + "are signed out." + NOTHING_TO_DO
                    + "\n\nNot you? Sign in with " + others + ", and remove what is not yours " + where()
                    + emptyAccount(change) + "\nIf you can't get in, " + ASK;
            case REMOVED_BY_ADMIN -> "An admin removed " + (change.sameProvider() ? "a " + who + " account" : who)
                    + " from your RemoteRPG account. Devices signed in with it are signed out. From now on, sign in "
                    + "with " + others + "." + emptyAccount(change)
                    + "\n\nIf you did not ask for this, " + ASK;
        };
    }

    /** Several changes, a line each, in the order they were made, and what they come to. */
    private String text(List<SignInWayChanged> changes) {
        return "How your RemoteRPG account is signed in to has changed:\n"
                + changes.stream().map(change -> "- " + switch (change.kind()) {
                    case ADDED -> (change.sameProvider() ? "another " + change.provider().label() + " account"
                            : change.provider().label()) + " was added";
                    case REMOVED -> change.provider().label() + " was removed";
                    case REMOVED_BY_ADMIN -> change.provider().label() + " was removed by an admin";
                }).collect(Collectors.joining("\n"))
                + "\nNow it is signed in to with: " + counted(changes.getLast().now())
                + ".\nIf this was you, there is nothing to do."
                + "\n\nNot you? Sign in with one you had before, and remove what is not yours " + where()
                + "\nIf you can't get in, " + ASK;
    }

    /** Told where whoever has the one removed reads: not that the account is theirs, as it may not be. */
    private static String ownText(Contact contact) {
        return (contact.telegram() ? "This Telegram account"
                : "The " + contact.provider().label() + " account with this email address")
                + " can no longer sign in to the RemoteRPG account it was added to. If you did not expect this, " + ASK
                + "\nSigning in with it now makes a new, empty account.";
    }

    private static String one(SignInWayChanged change) {
        return change.sameProvider() ? "One of your " + change.provider().label() + " accounts"
                : change.provider().label();
    }

    private static String emptyAccount(SignInWayChanged change) {
        return change.addedByItsEmail() ? "" : "\nDon't use the one removed: that makes a new, empty account.";
    }

    private String where() {
        return publicUrl.isEmpty() ? "under \"Ways to sign in...\" in the menu with your name on the home page."
                : "here: " + publicUrl + "/#/ways";
    }

    /** "Google, 2 Discord accounts": the providers, with how many accounts at each when there are several. */
    private static String counted(List<SignInProvider> providers) {
        return providers.stream().distinct().map(provider -> {
            int count = Collections.frequency(providers, provider);
            return count == 1 ? provider.label() : count + " " + provider.label() + " accounts";
        }).collect(Collectors.joining(", "));
    }
}
