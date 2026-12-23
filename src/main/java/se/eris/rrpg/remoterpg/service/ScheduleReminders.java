package se.eris.rrpg.remoterpg.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.DiscordOptions.SessionReminders;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Set;

/**
 * Calls the planned sessions to mind in their campaigns' Discord channels, as each campaign's options say: the day
 * before (at the hour it starts) and two hours before, mentioning nobody. A reminder is marked as done before it is
 * posted, by an update only one can make, so it is never posted twice (also across a restart), and never once the
 * session has started. One that would come right after the session was planned or moved (which was posted, or not, by
 * the GM's choice) is passed over, as is the day before's when the one two hours before is due too.
 */
@Component
public class ScheduleReminders {

    private static final Logger log = LoggerFactory.getLogger(ScheduleReminders.class);
    static final Duration DAY_BEFORE = Duration.ofHours(24);
    static final Duration HOURS_BEFORE = Duration.ofHours(2);

    private final PlannedSessionRepository planned;
    private final GameSessionRepository sessions;
    private final CampaignDiscord discord;
    private final Clock clock = Clock.systemUTC();

    public ScheduleReminders(PlannedSessionRepository planned, GameSessionRepository sessions,
                             CampaignDiscord discord) {
        this.planned = planned;
        this.sessions = sessions;
        this.discord = discord;
    }

    /**
     * What is due for a session now: each reminder to mark as done, and whether to post it too (or pass it over).
     */
    record Due(boolean markDay, boolean postDay, boolean markHours, boolean postHours) {
        static final Due NOTHING = new Due(false, false, false, false);

        boolean any() {
            return markDay || markHours;
        }
    }

    /** What is due for the session at the time, with the campaign's reminders. */
    static Due due(PlannedSession session, SessionReminders reminders, Instant now) {
        Instant start = session.getStartsAt();
        if (session.canceled() || !now.isBefore(start)) {
            return Due.NOTHING;
        }
        Instant hoursMark = start.minus(HOURS_BEFORE);
        Instant dayMark = start.minus(DAY_BEFORE);
        boolean hoursTime = !now.isBefore(hoursMark);
        boolean markHours = reminders.twoHours() && session.getHoursRemindedAt() == null && hoursTime;
        boolean postHours = markHours && !session.getChangedAt().isAfter(hoursMark);
        boolean markDay = reminders.dayBefore() && session.getDayRemindedAt() == null && !now.isBefore(dayMark);
        boolean postDay = markDay && !session.getChangedAt().isAfter(dayMark) && !(hoursTime && reminders.twoHours());
        return new Due(markDay, postDay, markHours, postHours);
    }

    /** Looks for reminders due, every minute. */
    @Scheduled(fixedDelay = 60_000, initialDelay = 30_000)
    public void tick() {
        try {
            remind(clock.instant().truncatedTo(ChronoUnit.MICROS));
        } catch (RuntimeException e) {
            log.warn("Could not look for session reminders: {}", e.getClass().getSimpleName());
        }
    }

    /** Posts the reminders due at the time. */
    void remind(Instant now) {
        for (PlannedSession session : planned.findByCanceledAtIsNullAndStartsAtBetween(now, now.plus(DAY_BEFORE))) {
            SessionReminders reminders = discord.remindersOf(session.getSessionId());
            Due due = due(session, reminders, now);
            if (!due.any()) {
                continue;
            }
            GameSession campaign = sessions.findCommitted(Set.of(session.getSessionId())).get(session.getSessionId());
            if (campaign == null) {
                continue; // in the trash: its reminders stay due, should it be restored in time
            }
            boolean postDay = due.markDay()
                    && planned.markDayReminded(session.getId(), session.getStartsAt(), now) > 0 && due.postDay();
            boolean postHours = due.markHours()
                    && planned.markHoursReminded(session.getId(), session.getStartsAt(), now) > 0 && due.postHours();
            if (postDay || postHours) {
                discord.postScheduleLater(session.getSessionId(),
                        DiscordTexts.reminder(campaign.getName(), session.getStartsAt(), discord.publicUrl()));
            }
        }
    }
}
