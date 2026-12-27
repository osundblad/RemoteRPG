package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.service.RollRefusedException;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * A participant's pings, measures and templates closer together than their intervals do not go out; rolls and commands
 * that add to the logs go through in a burst, then one each interval.
 */
class CommandThrottlesTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final CommandThrottles throttles = new CommandThrottles(now::get);
    private final UUID alice = UUID.randomUUID();
    private final UUID bob = UUID.randomUUID();

    @Test
    void aPingTooSoonAfterTheLastIsDropped_perParticipant() {
        assertThat(throttles.ping(alice)).isTrue();
        assertThat(throttles.ping(alice)).isFalse();
        assertThat(throttles.ping(bob)).isTrue();

        now.addAndGet(CommandThrottles.PING_INTERVAL_MS);
        assertThat(throttles.ping(alice)).isTrue();
    }

    @Test
    void theFirstRollsGoThroughHoweverFast_thenOneEachInterval_perParticipant() {
        rollAllAtOnce(alice);

        rollRefused(alice);
        assertThatCode(() -> throttles.roll(bob)).doesNotThrowAnyException();
        now.addAndGet(CommandThrottles.ROLL_INTERVAL_MS - 1);
        rollRefused(alice);
        now.addAndGet(1);
        assertThatCode(() -> throttles.roll(alice)).doesNotThrowAnyException();
        rollRefused(alice);
    }

    @Test
    void afterAFewSecondsWithoutARollAllTheFastOnesAreThereAgain() {
        rollAllAtOnce(alice);
        now.addAndGet(CommandThrottles.ROLL_BURST * CommandThrottles.ROLL_INTERVAL_MS);

        rollAllAtOnce(alice);

        rollRefused(alice);
    }

    @Test
    void threeQuickClicksOnADie_everyFewSecondsAllEvening_areNeverRefused() {
        for (int turn = 0; turn < 100; turn++) {
            for (int click = 0; click < 3; click++) {
                assertThatCode(() -> throttles.roll(alice)).doesNotThrowAnyException();
                now.addAndGet(80);
            }
            now.addAndGet(3_000);
        }
    }

    /** All the rolls that go through however fast they come, made at the same moment. */
    private void rollAllAtOnce(UUID participantId) {
        for (int i = 0; i < CommandThrottles.ROLL_BURST; i++) {
            assertThatCode(() -> throttles.roll(participantId)).doesNotThrowAnyException();
        }
    }

    private void rollRefused(UUID participantId) {
        refused(() -> throttles.roll(participantId), HttpStatus.TOO_MANY_REQUESTS,
                "Too many rolls at once, so this one was not made. Wait a second.");
    }

    /** The board stays as it was after a roll too many, but not after a change of a clock or a resource. */
    @Test
    void onlyARollTooManyIsRefusedAsOne() {
        rollAllAtOnce(alice);
        for (int i = 0; i < CommandThrottles.LOGGED_BURST; i++) {
            throttles.logged(alice);
        }

        assertThatThrownBy(() -> throttles.roll(alice)).isInstanceOf(RollRefusedException.class);
        assertThatThrownBy(() -> throttles.logged(alice)).isNotInstanceOf(RollRefusedException.class);
    }

    @Test
    void pingsAndRollsAreCountedApart() {
        throttles.roll(alice);

        assertThat(throttles.ping(alice)).isTrue();
    }

    @Test
    void aLiveMeasureTooSoonAfterTheLastIsDropped_perParticipant_itsEndCountedApart() {
        assertThat(throttles.measure(alice, false)).isTrue();
        assertThat(throttles.measure(alice, false)).isFalse();
        assertThat(throttles.measure(bob, false)).isTrue();
        // Let go right after a move: the end still goes out, but not another end at once.
        assertThat(throttles.measure(alice, true)).isTrue();
        assertThat(throttles.measure(alice, true)).isFalse();

        now.addAndGet(CommandThrottles.MEASURE_INTERVAL_MS);
        assertThat(throttles.measure(alice, false)).isTrue();
        assertThat(throttles.measure(alice, true)).isFalse();
        now.addAndGet(CommandThrottles.MEASURE_END_INTERVAL_MS);
        assertThat(throttles.measure(alice, true)).isTrue();
        // A browser sends a live measure every 40 ms: none of it is lost.
        assertThat(CommandThrottles.MEASURE_INTERVAL_MS).isLessThan(40);
    }

    @Test
    void aTemplateIsThrottledAsAMeasureIs_butCountedApartFromMeasures() {
        assertThat(throttles.template(alice, false)).isTrue();
        assertThat(throttles.template(alice, false)).isFalse();
        assertThat(throttles.template(bob, false)).isTrue();
        assertThat(throttles.template(alice, true)).isTrue();
        assertThat(throttles.template(alice, true)).isFalse();
        // Measuring right after placing a template loses neither.
        assertThat(throttles.measure(alice, false)).isTrue();
        assertThat(throttles.measure(alice, true)).isTrue();

        now.addAndGet(CommandThrottles.MEASURE_END_INTERVAL_MS);
        assertThat(throttles.template(alice, false)).isTrue();
        assertThat(throttles.template(alice, true)).isTrue();
    }

    @Test
    void ofTheCommandsThatAddToTheLogs_aBurstGoesThrough_thenOneEachInterval_perParticipant() {
        for (int i = 0; i < CommandThrottles.LOGGED_BURST; i++) {
            throttles.logged(alice);
        }

        refused(() -> throttles.logged(alice), HttpStatus.TOO_MANY_REQUESTS, "Too many changes, wait a moment");
        assertThatCode(() -> throttles.logged(bob)).doesNotThrowAnyException();
        now.addAndGet(CommandThrottles.LOGGED_INTERVAL_MS);
        assertThatCode(() -> throttles.logged(alice)).doesNotThrowAnyException();
        refused(() -> throttles.logged(alice), HttpStatus.TOO_MANY_REQUESTS, "Too many changes, wait a moment");
    }

    /** So that an owner does not pester a GM, whose page shows each offer. */
    @Test
    void anOwnerOffersTheCampaignAFewTimesAtOnce_thenSlowly() {
        for (int i = 0; i < CommandThrottles.OFFER_BURST; i++) {
            throttles.offered(alice);
        }

        refused(() -> throttles.offered(alice), HttpStatus.TOO_MANY_REQUESTS, "Too many offers at once");
        assertThatCode(() -> throttles.offered(bob)).doesNotThrowAnyException();
        now.addAndGet(CommandThrottles.OFFER_INTERVAL_MS);
        assertThatCode(() -> throttles.offered(alice)).doesNotThrowAnyException();
        refused(() -> throttles.offered(alice), HttpStatus.TOO_MANY_REQUESTS, "Too many offers at once");
    }

    /** Every board draws the ways again with each. */
    @Test
    void aPlayerSuggestsAFewWaysAtOnce_thenOneEachInterval() {
        for (int i = 0; i < CommandThrottles.SUGGESTION_BURST; i++) {
            throttles.suggested(alice);
        }

        refused(() -> throttles.suggested(alice), HttpStatus.TOO_MANY_REQUESTS, "Too many ways at once");
        assertThatCode(() -> throttles.suggested(bob)).doesNotThrowAnyException();
        now.addAndGet(CommandThrottles.SUGGESTION_INTERVAL_MS);
        assertThatCode(() -> throttles.suggested(alice)).doesNotThrowAnyException();
        refused(() -> throttles.suggested(alice), HttpStatus.TOO_MANY_REQUESTS, "Too many ways at once");
    }

    @Test
    void timesOlderThanAMinuteAreForgotten() {
        throttles.ping(alice);
        throttles.roll(alice);
        throttles.measure(alice, false);
        throttles.measure(alice, true);
        throttles.template(alice, false);
        throttles.template(alice, true);
        throttles.logged(alice);
        throttles.offered(alice);
        throttles.suggested(alice);
        now.addAndGet(CommandThrottles.FORGET_AFTER_MS);
        throttles.ping(bob);
        now.addAndGet(1);

        throttles.forget();

        assertThat(throttles.remembered()).isOne();
    }
}
