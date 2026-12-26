package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.config.SchedulingConfig;
import se.eris.rrpg.remoterpg.service.TelegramMessages.Sent;
import se.eris.rrpg.remoterpg.store.DatabaseWatch;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Tells the admins and superadmins with Telegram who want it that the server cannot use its database, and those told
 * that it can again. One message for each: the first when the database has been away for {@link #WAIT}, or as soon as
 * the game masters of a campaign are told that it is not saved ({@link UnsavedCampaigns}); the second when it has
 * worked for {@link #WAIT}, or for longer after several outages ({@link #MOST_WAIT}), and all campaigns are saved, so
 * that a database that comes and goes is one outage. Within an outage a message more is sent when only some campaigns
 * were not saved and then the database is away, and when all had worked and it then lasts long again
 * ({@link #ANEW_AFTER}). While Telegram cannot be reached, as when the server has lost its network, it is tried again,
 * less and less often ({@link #MOST_RETRY}).
 * <p>
 * Whom to tell is asked of the users kept in memory, as the database is not there to be asked; and it is read while
 * all is well too, for when those are not to be had. Then, for as long as the database is away, somebody may be told
 * whose admin role or Telegram account was removed just before it went: the messages say nothing that is a secret.
 */
@Slf4j
@Component
public class OutageNotices {

    /** How long the database is away before it is told, and works again before that is. */
    static final Duration WAIT = Duration.ofMinutes(1);
    static final Duration RETRY = Duration.ofMinutes(1);
    /** How long there is between two tries at most: each time as long as it has been tried. */
    static final Duration MOST_RETRY = Duration.ofMinutes(15);
    /**
     * How long all must work at most before an outage is over. It is {@link #WAIT}, doubled for each outage told
     * within {@link #LATELY} of the one before: a database that comes and goes all night is soon one outage.
     */
    static final Duration MOST_WAIT = Duration.ofMinutes(32);
    static final Duration LATELY = Duration.ofHours(3);
    /**
     * How long an outage that was told lasts, when all had worked for {@link #WAIT} meanwhile, before it is told anew:
     * whoever looked then takes it to be over. At most once in {@link #ANEW_GAP}. When all had worked for as long as
     * this, it may come and go meanwhile.
     */
    static final Duration ANEW_AFTER = Duration.ofMinutes(15);
    static final Duration ANEW_GAP = Duration.ofHours(1);
    /** How long is waited to be told whom to tell, which asks the database now and then, and that may hang. */
    static final Duration READ_WAIT = Duration.ofSeconds(2);
    /** After how long one that hangs is given up and another begun: it may hang for good. */
    static final Duration READ_GIVEN_UP = Duration.ofMinutes(15);
    /** How long it is tried to tell that the database works again. */
    static final Duration TELL_BACK_FOR = Duration.ofHours(1);

    static final String AWAY = """
            RemoteRPG can't use its database. Games go on, but nothing is being saved, and nobody new can join.

            It saves by itself once the database works again. If you look after the server: fix the database and leave \
            the app running. Stopping or restarting the app now can lose what is not saved.""";

    /** When the database answers, but what waits of a campaign has not been saved for long. */
    static final String UNSAVED = """
            RemoteRPG can't save all its games. They go on, but what happens in some of them is not being saved.

            It saves by itself once it can again. If you look after the server: look at the app's log and at the \
            database, and leave the app running. Stopping or restarting the app now can lose what is not saved.""";

    /** A message to be sent to each once, and who is done with: told, or not to be told as Telegram refuses it. */
    private static final class Message {
        private final String text;
        private final Set<UUID> told = new HashSet<>();
        private final Set<UUID> done = new HashSet<>();
        private final Instant since;
        private Instant nextTry;

        private Message(String text, Instant since) {
            this.text = text;
            this.since = since;
            this.nextTry = since;
        }

        /** The message that takes this one's place: who was told of this one is told of the end too. */
        private Message followedBy(String next, Instant now) {
            Message message = new Message(next, now);
            message.told.addAll(told);
            return message;
        }

        /** The next try: a minute on, then after as long as it has been tried, up to {@link #MOST_RETRY}. */
        private void tried(Instant now) {
            Duration between = Duration.between(since, now);
            nextTry = now.plus(between.compareTo(RETRY) < 0 ? RETRY
                    : between.compareTo(MOST_RETRY) > 0 ? MOST_RETRY : between);
        }
    }

    /** A time without the database. */
    private static final class Outage {
        private Instant since;
        /**
         * How long it has been away in all, as it may come and go, since all last worked for {@link #WAIT}; and when it
         * was last seen so, null while there.
         */
        private Duration away = Duration.ZERO;
        private @Nullable Instant awayAt;
        /** Since when it is an outage again, all having worked for {@link #WAIT} after it was told; else null. */
        private @Nullable Instant anewSince;
        /** Whether all had worked for {@link #ANEW_AFTER} then, so that a shorter time that works changes nothing. */
        private boolean anewAfterLong;
        /** Since when all works again; null while it does not. */
        private @Nullable Instant worksSince;
        /** What is told of it; null until it has lasted long enough. */
        private @Nullable Message message;

        private Outage(Instant since) {
            this.since = since;
        }

        /** Adds the time since the last look, when the database was away then. */
        private void look(Instant now, boolean isAway) {
            if (awayAt != null) {
                away = away.plus(Duration.between(awayAt, now));
            }
            awayAt = isAway ? now : null;
        }

        /** It is away again after it was told, and all had worked for so long: it may have to be told anew. */
        private void again(Instant now, Duration worked) {
            boolean forLong = worked.compareTo(ANEW_AFTER) >= 0;
            if (forLong || !anewAfterLong) {
                anewSince = now;
                anewAfterLong = forLong;
                away = Duration.ZERO;
            }
        }

        /** It is told anew: as an outage that began when it came back. */
        private void toldAnew() {
            if (anewSince != null) {
                since = anewSince;
            }
            anewSince = null;
            anewAfterLong = false;
            away = Duration.ZERO;
        }
    }

    /** That an outage is over, for those who were told of it. */
    private record Back(Message message, Message outage, Instant until) {
    }

    private final DatabaseWatch database;
    private final UnsavedCampaigns campaigns;
    private final Users users;
    private final TelegramMessages telegram;
    private final String publicUrl;
    private final Clock clock;

    private @Nullable Outage outage;
    private @Nullable Back back;
    /** How many outages were told, each soon after the one before, and when the last was over. */
    private int toldLately;
    private Instant lastOver = Instant.MIN;
    /** Whom to tell, as last read, and when it is read next. */
    private Map<UUID, String> chats = Map.of();
    private Instant readNext = Instant.MIN;
    /** Reads whom to tell, on a thread of its own, and since when; there is one at a time. */
    private @Nullable FutureTask<Map<UUID, String>> reading;
    private Instant readingSince = Instant.MIN;

    @Autowired
    public OutageNotices(DatabaseWatch database, UnsavedCampaigns campaigns, Users users, TelegramMessages telegram,
                         @Value("${rrpg.public-url:}") String publicUrl) {
        this(database, campaigns, users, telegram, publicUrl, Clock.systemUTC());
    }

    OutageNotices(DatabaseWatch database, UnsavedCampaigns campaigns, Users users, TelegramMessages telegram,
                  @Nullable String publicUrl, Clock clock) {
        this.database = database;
        this.campaigns = campaigns;
        this.users = users;
        this.telegram = telegram;
        this.publicUrl = publicUrl == null ? "" : publicUrl.strip().replaceAll("/+$", "");
        this.clock = clock;
    }

    /** Looks how the database is, and tells what is to be told. */
    @Scheduled(fixedDelay = 5_000, scheduler = SchedulingConfig.WATCHES)
    public synchronized void look() {
        if (!telegram.enabled()) {
            return;
        }
        Instant now = clock.instant();
        Instant unsavedSince = campaigns.longest();
        if (database.isAway() || unsavedSince != null) {
            away(now, unsavedSince);
        } else {
            works(now);
        }
    }

    private void away(Instant now, @Nullable Instant unsavedSince) {
        Duration worked = outage == null || outage.worksSince == null ? Duration.ZERO
                : Duration.between(outage.worksSince, now);
        boolean workedAWhile = worked.compareTo(WAIT) >= 0;
        if (outage == null || workedAWhile && outage.message == null) { // one nobody was told of is over by then
            outage = new Outage(unsavedSince != null && unsavedSince.isBefore(now) ? unsavedSince : now);
        }
        boolean isAway = database.isAway();
        outage.look(now, isAway);
        if (workedAWhile && outage.message != null) {
            outage.again(now, worked);
        }
        outage.worksSince = null;
        boolean awayForLong = outage.away.compareTo(WAIT) >= 0;
        if (outage.message == null) {
            if (unsavedSince != null || awayForLong) {
                outage.message = new Message(isAway ? AWAY : UNSAVED, now);
                back = null; // that the one before is over would now be read as if this one were
            }
        } else if (isAway && awayForLong && outage.message.text.equals(UNSAVED)) {
            outage.message = outage.message.followedBy(AWAY, now);
        } else if (outage.anewSince != null && !now.isBefore(outage.anewSince.plus(ANEW_AFTER))
                && !now.isBefore(outage.message.since.plus(ANEW_GAP)) && (unsavedSince != null || awayForLong)) {
            outage.message = outage.message.followedBy(isAway ? AWAY : UNSAVED, now);
            outage.toldAnew();
        }
        if (outage.message != null) {
            tell(outage.message, now, null);
        }
    }

    private void works(Instant now) {
        if (outage != null) {
            outage.look(now, false);
            if (outage.worksSince == null) {
                outage.worksSince = now;
            } else if (!now.isBefore(outage.worksSince.plus(outage.message == null ? WAIT : worksFor()))) {
                if (outage.message != null) {
                    toldLately = lately(outage.since) ? toldLately + 1 : 1;
                    lastOver = outage.worksSince;
                    back = new Back(new Message(backText(Duration.between(outage.since, outage.worksSince)), now),
                            outage.message, now.plus(TELL_BACK_FOR));
                }
                outage = null;
            }
        } else if (!now.isBefore(readNext)) {
            readNext = now.plus(RETRY);
            chats();
        }
        if (back != null) {
            if (now.isAfter(back.until) || back.message.done.containsAll(back.outage.told)
                    && !now.isBefore(back.message.nextTry)) {
                back = null;
            } else {
                tell(back.message, now, back.outage.told);
            }
        }
    }

    /** How long all is to work before the outage under way, which was told, is over. */
    private Duration worksFor() {
        Duration wait = lately(outage.since) ? WAIT.multipliedBy(1L << Math.min(toldLately, 10)) : WAIT;
        return wait.compareTo(MOST_WAIT) > 0 ? MOST_WAIT : wait;
    }

    private boolean lately(Instant began) {
        return toldLately > 0 && began.isBefore(lastOver.plus(LATELY));
    }

    /** Sends the message to those it has not reached, when it is time to; to those {@code among}, or to all. */
    private void tell(Message message, Instant now, @Nullable Set<UUID> among) {
        if (now.isBefore(message.nextTry)) {
            return;
        }
        message.tried(now);
        chats().forEach((userId, chat) -> {
            if (!message.done.contains(userId) && (among == null || among.contains(userId))) {
                telegram.sendOnce(chat, message.text).thenAccept(sent -> sent(message, userId, sent));
            }
        });
    }

    private synchronized void sent(Message message, UUID userId, Sent sent) {
        if (sent == Sent.TAKEN || sent == Sent.NO_ANSWER) { // told maybe: then of the end too, but tried again
            message.told.add(userId);
        }
        if (sent != Sent.NOT_NOW && sent != Sent.NO_ANSWER) {
            message.done.add(userId);
        }
    }

    /** Whom to tell: who is an admin, has Telegram and wants it now, or as it was last read when that cannot be. */
    private Map<UUID, String> chats() {
        Instant now = clock.instant();
        if (reading != null && !reading.isDone() && !now.isBefore(readingSince.plus(READ_GIVEN_UP))) {
            reading.cancel(true);
        }
        if (reading == null || reading.isDone()) { // what one that hung has read in the end is old by now
            readingSince = now;
            reading = new FutureTask<>(users::chatsForOutages);
            Thread.ofVirtual().name("outage-chats").start(reading);
            try {
                chats = reading.get(READ_WAIT.toMillis(), TimeUnit.MILLISECONDS);
            } catch (ExecutionException | TimeoutException e) {
                log.debug("Who is told of outages could not be read: as it was read before", e);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        return chats;
    }

    private @NonNull String backText(Duration lasted) {
        return "RemoteRPG works and saves its games again, after " + words(lasted) + "."
                + (publicUrl.isEmpty() ? ""
                : "\n\nTurn these messages on or off: " + publicUrl + "/#/admin/users");
    }

    /** As people say it: 14 minutes, 3 hours and 5 minutes. */
    static @NonNull String words(Duration lasted) {
        long minutes = Math.max(1, (lasted.toSeconds() + 30) / 60);
        if (minutes < 120) {
            return count(minutes, "minute");
        }
        return count(minutes / 60, "hour") + (minutes % 60 == 0 ? "" : " and " + count(minutes % 60, "minute"));
    }

    private static String count(long number, String unit) {
        return number + " " + unit + (number == 1 ? "" : "s");
    }
}
