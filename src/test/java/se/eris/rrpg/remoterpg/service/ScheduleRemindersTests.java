package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.DiscordOptions.SessionReminders;
import se.eris.rrpg.remoterpg.domain.PlannedSession;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Which reminders of a planned session are due when, and which are passed over. */
class ScheduleRemindersTests {

    private static final Instant START = Instant.parse("2026-12-20T18:00:00Z");
    /** Planned well before the reminders. */
    private static final Instant PLANNED = START.minus(Duration.ofDays(7));

    private static PlannedSession session(Instant changedAt) {
        return new PlannedSession(UUID.randomUUID(), START, 180, "Europe/Stockholm", null, changedAt);
    }

    private static ScheduleReminders.Due due(SessionReminders reminders, Duration before) {
        return ScheduleReminders.due(session(PLANNED), reminders, START.minus(before));
    }

    @ParameterizedTest
    @CsvSource({
            // reminders, minutes before the start, day marked, day posted, hours marked, hours posted
            "DAY_BEFORE, 1441, false, false, false, false",
            "DAY_BEFORE, 1440, true, true, false, false",
            "DAY_BEFORE, 600, true, true, false, false",
            "DAY_BEFORE, 60, true, true, false, false",
            "TWO_HOURS, 600, false, false, false, false",
            "TWO_HOURS, 120, false, false, true, true",
            "BOTH, 1440, true, true, false, false",
            "BOTH, 120, true, false, true, true",
            "NONE, 60, false, false, false, false",
    })
    void eachReminderComesAtItsTime(SessionReminders reminders, long minutesBefore, boolean markDay, boolean postDay,
                                    boolean markHours, boolean postHours) {
        assertThat(due(reminders, Duration.ofMinutes(minutesBefore)))
                .isEqualTo(new ScheduleReminders.Due(markDay, postDay, markHours, postHours));
    }

    @Test
    void nothingOnceItHasStarted() {
        assertThat(ScheduleReminders.due(session(PLANNED), SessionReminders.BOTH, START))
                .isEqualTo(ScheduleReminders.Due.NOTHING);
        assertThat(ScheduleReminders.due(session(PLANNED), SessionReminders.BOTH, START.plusSeconds(60)).any())
                .isFalse();
    }

    @Test
    void nothingForACancelledSession() {
        PlannedSession cancelled = session(PLANNED);
        cancelled.cancel(PLANNED.plusSeconds(60));

        assertThat(ScheduleReminders.due(cancelled, SessionReminders.BOTH, START.minus(Duration.ofHours(1))).any())
                .isFalse();
    }

    @Test
    void aSessionPlannedInsideTheWindowIsPassedOver_asThePlayersWereJustTold() {
        PlannedSession late = session(START.minus(Duration.ofHours(5)));

        ScheduleReminders.Due due = ScheduleReminders.due(late, SessionReminders.BOTH, START.minus(Duration.ofHours(4)));

        assertThat(due).isEqualTo(new ScheduleReminders.Due(true, false, false, false));
        assertThat(ScheduleReminders.due(late, SessionReminders.BOTH, START.minus(Duration.ofHours(2))))
                .isEqualTo(new ScheduleReminders.Due(true, false, true, true));
    }

    @Test
    void aReminderDoneIsNotDueAgain() {
        PlannedSession reminded = session(PLANNED);
        reminded.setDayRemindedAt(START.minus(Duration.ofHours(24)));
        reminded.setHoursRemindedAt(START.minus(Duration.ofHours(2)));

        assertThat(ScheduleReminders.due(reminded, SessionReminders.BOTH, START.minus(Duration.ofHours(1))).any())
                .isFalse();
    }

    @Test
    void movingASessionBringsItsRemindersBack() {
        PlannedSession moved = session(PLANNED);
        moved.setDayRemindedAt(START.minus(Duration.ofHours(24)));

        moved.retime(START.plus(Duration.ofDays(1)), 180, START.minus(Duration.ofHours(30)));

        assertThat(moved.getDayRemindedAt()).isNull();
        assertThat(moved.getMovedFrom()).isEqualTo(START);
        assertThat(moved.getSequence()).isEqualTo(1);
    }
}
