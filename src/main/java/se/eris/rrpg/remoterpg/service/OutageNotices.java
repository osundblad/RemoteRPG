package se.eris.rrpg.remoterpg.service;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.service.TelegramMessages.Sent;
import se.eris.rrpg.remoterpg.store.DatabaseWatch;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Tells the admins and superadmins with Telegram who want it that the server cannot use its database, and those told
 * that it can again. One message for each: the first when the database has been away for {@link #WAIT}, or as soon as
 * the game masters of a campaign are told that it is not saved ({@link UnsavedCampaigns}); the second when it has
 * worked for {@link #WAIT} and all campaigns are saved, so that a database that comes and goes is one outage. While
 * Telegram cannot be reached, as when the server has lost its network, it is tried again every {@link #RETRY}.
 * <p>
 * Whom to tell is asked of the users kept in memory, as the database is not there to be asked; and it is read while
 * all is well too, for when those are not to be had.
 */
@Slf4j
@Component
public class OutageNotices {

    /** How long the database is away before it is told, and works again before that is. */
    static final Duration WAIT = Duration.ofMinutes(1);
    static final Duration RETRY = Duration.ofMinutes(1);
    /** How long it is tried to tell that the database works again. */
    static final Duration TELL_BACK_FOR = Duration.ofHours(1);

    static final String AWAY = """
            RemoteRPG can't use its database. Games go on, but nothing is being saved, and nobody new can join.

            It saves by itself once the database works again. If you look after the server: fix the database and leave \
            the app running. Stopping or restarting the app now can lose what is not saved.""";

    /** A message to be sent to each once, and who is done with: told, or not to be told as Telegram refuses it. */
    private static final class Message {
        private final String text;
        private final Set<UUID> told = new HashSet<>();
        private final Set<UUID> done = new HashSet<>();
        private Instant nextTry;

        private Message(String text, Instant nextTry) {
            this.text = text;
            this.nextTry = nextTry;
        }
    }

    /** A time without the database. */
    private static final class Outage {
        private final Instant since;
        /** Since when it has been away without a break; null while it is there. */
        private @Nullable Instant awaySince;
        /** Since when all works again; null while it does not. */
        private @Nullable Instant worksSince;
        /** What is told of it; null until it has lasted long enough. */
        private @Nullable Message message;

        private Outage(Instant since) {
            this.since = since;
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
    /** Whom to tell, as last read, and when it is read next. */
    private Map<UUID, String> chats = Map.of();
    private Instant readNext = Instant.MIN;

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
    @Scheduled(fixedDelay = 5_000)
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
        if (outage == null) {
            outage = new Outage(unsavedSince != null && unsavedSince.isBefore(now) ? unsavedSince : now);
        }
        outage.worksSince = null;
        if (!database.isAway()) {
            outage.awaySince = null;
        } else if (outage.awaySince == null) {
            outage.awaySince = now;
        }
        if (outage.message == null && (unsavedSince != null || hasLasted(outage.awaySince, now))) {
            outage.message = new Message(AWAY, now);
            back = null; // that the one before is over would now be read as if this one were
        }
        if (outage.message != null) {
            tell(outage.message, now, null);
        }
    }

    private void works(Instant now) {
        if (outage != null) {
            outage.awaySince = null;
            if (outage.worksSince == null) {
                outage.worksSince = now;
            } else if (hasLasted(outage.worksSince, now)) {
                if (outage.message != null) {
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

    private static boolean hasLasted(@Nullable Instant since, Instant now) {
        return since != null && !now.isBefore(since.plus(WAIT));
    }

    /** Sends the message to those it has not reached, when it is time to; to those {@code among}, or to all. */
    private void tell(Message message, Instant now, @Nullable Set<UUID> among) {
        if (now.isBefore(message.nextTry)) {
            return;
        }
        message.nextTry = now.plus(RETRY);
        chats().forEach((userId, chat) -> {
            if (!message.done.contains(userId) && (among == null || among.contains(userId))) {
                telegram.sendOnce(chat, message.text).thenAccept(sent -> sent(message, userId, sent));
            }
        });
    }

    private synchronized void sent(Message message, UUID userId, Sent sent) {
        if (sent == Sent.TAKEN) {
            message.told.add(userId);
        }
        if (sent != Sent.NOT_NOW) {
            message.done.add(userId);
        }
    }

    /** Whom to tell: who is an admin, has Telegram and wants it now, or as it was last read when that cannot be. */
    private Map<UUID, String> chats() {
        try {
            chats = users.chatsForOutages();
        } catch (RuntimeException e) {
            log.debug("Who is told of outages could not be read: as it was read before", e);
        }
        return chats;
    }

    private @NonNull String backText(Duration lasted) {
        return "RemoteRPG's database works again, after " + words(lasted) + ". The games are saved."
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
