package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.service.SiteNotices;
import se.eris.rrpg.remoterpg.service.SiteNotices.Level;
import se.eris.rrpg.remoterpg.service.SiteNotices.Notice;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * The notices at the top of the home page: put up, changed, taken down and put back (by admins: see
 * SiteNoticesControllerTests), gone by themselves when their time comes, and kept in the database for the next start.
 */
@ApplicationTest
class SiteNoticesTests {

    private static final Instant START = Instant.parse("2026-12-23T17:59:00Z");

    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;

    private final TestClock clock = new TestClock();
    private SiteNotices notices;

    /** A clock the test moves on. */
    private static final class TestClock extends Clock {
        private Instant now = START;

        void pass(Duration time) {
            now = now.plus(time);
        }

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }
    }

    @BeforeEach
    void noneUp() {
        new TransactionTemplate(transactions).executeWithoutResult(_ -> jdbc.update("delete from home_notice"));
        notices = restarted();
    }

    /** The notices as a server just started reads them. */
    private SiteNotices restarted() {
        return new SiteNotices(jdbc, transactions, clock);
    }

    private Notice putUp(Level level, String text) {
        Notice notice = notices.putUp(level, text, null);
        clock.pass(Duration.ofMinutes(1));
        return notice;
    }

    private static void assertRefused(HttpStatus status, String message, Runnable call) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).isEqualTo(status);
            assertThat(e.getReason()).contains(message);
        });
    }

    @Test
    void aNoticeIsTrimmed_andStillUpAfterARestart() {
        Notice notice = notices.putUp(Level.WARNING, "  Restart at **18:00**.\nBack at 18:05.  ",
                START.plus(Duration.ofHours(1)));

        assertThat(notice.text()).isEqualTo("Restart at **18:00**.\nBack at 18:05.");
        assertThat(notice.putUpAt()).isEqualTo(START);
        assertThat(notices.up()).containsExactly(notice);
        assertThat(restarted().up()).containsExactly(notice);
    }

    @Test
    void theMostSevereComeFirst_thenTheOnePutUpLast_alsoAfterARestart() {
        putUp(Level.INFO, "News");
        putUp(Level.CRITICAL, "Old trouble");
        putUp(Level.CRITICAL, "New trouble");

        assertThat(notices.up()).extracting(Notice::text).containsExactly("New trouble", "Old trouble", "News");
        assertThat(restarted().up()).isEqualTo(notices.up());
    }

    @Nested
    class Refused {

        @Test
        void withoutALevelOrText_orTooLong() {
            assertRefused(HttpStatus.BAD_REQUEST, "level", () -> notices.putUp(null, "Text", null));
            assertRefused(HttpStatus.BAD_REQUEST, "Write", () -> notices.putUp(Level.INFO, "  ", null));
            assertRefused(HttpStatus.BAD_REQUEST, "Write", () -> notices.putUp(Level.INFO, null, null));
            assertRefused(HttpStatus.BAD_REQUEST, "at most 500",
                    () -> notices.putUp(Level.INFO, "x".repeat(SiteNotices.MAX_LENGTH + 1), null));
            String halfAnEmoji = String.valueOf((char) 0xD83C);
            assertRefused(HttpStatus.BAD_REQUEST, "half a character",
                    () -> notices.putUp(Level.INFO, "Party " + halfAnEmoji + "!", null));
            assertThat(notices.up()).isEmpty();
            putUp(Level.INFO, "Party " + Character.toString(0x1F389));

            assertThat(putUp(Level.INFO, "x".repeat(SiteNotices.MAX_LENGTH)).text())
                    .hasSize(SiteNotices.MAX_LENGTH);
        }

        @Test
        void aTimeToTakeItDownThatHasPassed_orIsMoreThanAYearAway() {
            assertRefused(HttpStatus.BAD_REQUEST, "has passed", () -> notices.putUp(Level.INFO, "Text", START));
            assertRefused(HttpStatus.BAD_REQUEST, "within a year", () -> notices.putUp(Level.INFO, "Text", Instant.MAX));
        }

        @Test
        void aFourth_untilOneIsDown() {
            Notice first = putUp(Level.INFO, "One");
            putUp(Level.INFO, "Two");
            notices.putUp(Level.INFO, "Three", clock.instant().plus(Duration.ofHours(1)));
            assertRefused(HttpStatus.CONFLICT, "At most 3", () -> notices.putUp(Level.CRITICAL, "Four", null));

            clock.pass(Duration.ofHours(1)); // the third goes by itself, and makes room
            putUp(Level.CRITICAL, "Four");
            notices.takeDown(first.id());
            putUp(Level.CRITICAL, "Five");

            assertThat(notices.up()).extracting(Notice::text).containsExactly("Five", "Four", "Two");
            assertThat(jdbc.queryForObject("select count(*) from home_notice", Integer.class))
                    .as("the one whose time passed is cleared away").isEqualTo(3);
        }
    }

    @Test
    void aNoticeGoesWhenItsTimeComes_andCanThenNotBeChanged() {
        Notice notice = notices.putUp(Level.WARNING, "Restart at 18:00", START.plus(Duration.ofMinutes(10)));

        clock.pass(Duration.ofMinutes(9));
        assertThat(notices.up()).containsExactly(notice);
        clock.pass(Duration.ofMinutes(1));
        assertThat(notices.up()).isEmpty();
        assertThat(restarted().up()).isEmpty();
        assertRefused(HttpStatus.NOT_FOUND, "taken down meanwhile",
                () -> notices.change(notice.id(), Level.INFO, "Still here", null));
    }

    @Nested
    class Changing {

        @Test
        void keepsItsAgeAndPlace() {
            Notice older = notices.putUp(Level.INFO, "Oldr", START.plus(Duration.ofHours(5)));
            clock.pass(Duration.ofMinutes(1));
            Notice newer = putUp(Level.INFO, "Newer");

            Notice changed = notices.change(older.id(), Level.INFO, " Older ", null);

            assertThat(changed).isEqualTo(new Notice(older.id(), Level.INFO, "Older", START, null));
            assertThat(notices.up()).containsExactly(newer, changed);
            assertThat(restarted().up()).containsExactly(newer, changed);

            notices.change(older.id(), Level.WARNING, "Older", null);
            assertThat(notices.up()).extracting(Notice::text).containsExactly("Older", "Newer");
        }

        @Test
        void isCheckedAsANewOne_andRefusedOnceItIsDown() {
            Notice notice = putUp(Level.INFO, "News");
            assertRefused(HttpStatus.BAD_REQUEST, "Write", () -> notices.change(notice.id(), Level.INFO, "", null));
            assertThat(notices.up()).containsExactly(notice);

            notices.takeDown(notice.id());

            assertRefused(HttpStatus.NOT_FOUND, "taken down meanwhile",
                    () -> notices.change(notice.id(), Level.INFO, "Newer", null));
        }
    }

    /** Every open page asks each minute, from the server's first moment: none of them waits for the database. */
    @Test
    void areReadAsTheServerStarts_notWhenFirstAskedFor() {
        Notice notice = putUp(Level.INFO, "News");
        JdbcTemplate database = spy(jdbc);
        SiteNotices started = new SiteNotices(database, transactions, clock);
        started.afterSingletonsInstantiated();
        clearInvocations(database);

        assertThat(started.up()).containsExactly(notice);

        verifyNoInteractions(database);
    }

    @Test
    void takingDownTellsWhetherItWasUp_notOnceItsTimeHasPassed() {
        Notice timed = notices.putUp(Level.INFO, "Tonight", START.plus(Duration.ofHours(1)));
        Notice other = putUp(Level.INFO, "News");
        clock.pass(Duration.ofHours(1));

        assertThat(notices.takeDown(timed.id())).isFalse();
        assertThat(notices.takeDown(other.id())).isTrue();
        assertThat(notices.takeDown(other.id())).isFalse();
        assertThat(notices.up()).isEmpty();
    }

    @Test
    void aNoticeUpWhenItIsTakenDownWasUp_howeverLongTheDatabaseTakes() {
        Notice notice = notices.putUp(Level.INFO, "Tonight", START.plus(Duration.ofSeconds(1)));
        JdbcTemplate slow = spy(jdbc);
        doAnswer(delete -> {
            clock.pass(Duration.ofSeconds(2));
            return delete.callRealMethod();
        }).when(slow).update(startsWith("delete"), eq(notice.id()));

        assertThat(new SiteNotices(slow, transactions, clock).takeDown(notice.id())).isTrue();
        assertThat(restarted().up()).isEmpty();
    }

    @Nested
    class PuttingBack {

        @Test
        void bringsBackTheSameNotice() {
            Notice notice = putUp(Level.CRITICAL, "Trouble");
            notices.takeDown(notice.id());
            notices.takeDown(notice.id()); // down already: nothing more
            assertThat(notices.up()).isEmpty();
            assertThat(restarted().up()).isEmpty();

            notices.putBack(notice.id());
            notices.putBack(notice.id()); // up already: nothing more

            assertThat(notices.up()).containsExactly(notice);
            assertThat(restarted().up()).containsExactly(notice);
        }

        @Test
        void isRefusedWhileThreeOthersAreUp_orWhenItsTimePassed_orWhenItIsNotKnown() {
            Notice notice = notices.putUp(Level.INFO, "Zero", START.plus(Duration.ofHours(1)));
            notices.takeDown(notice.id());
            Notice one = putUp(Level.INFO, "One");
            putUp(Level.INFO, "Two");
            putUp(Level.INFO, "Three");
            assertRefused(HttpStatus.CONFLICT, "At most 3", () -> notices.putBack(notice.id()));

            notices.takeDown(one.id());
            clock.pass(Duration.ofHours(1));
            assertRefused(HttpStatus.NOT_FOUND, "no longer", () -> notices.putBack(notice.id()));
            assertRefused(HttpStatus.NOT_FOUND, "no longer", () -> notices.putBack(UUID.randomUUID()));
        }

        @Test
        void remembersOnlyTheLastTen() {
            Notice first = putUp(Level.INFO, "First");
            notices.takeDown(first.id());
            Notice second = putUp(Level.INFO, "Second");
            notices.takeDown(second.id());
            for (int i = 0; i < 9; i++) {
                notices.takeDown(putUp(Level.INFO, "More " + i).id());
            }

            assertRefused(HttpStatus.NOT_FOUND, "no longer", () -> notices.putBack(first.id()));
            notices.putBack(second.id());
            assertThat(notices.up()).containsExactly(second);
        }
    }
}
