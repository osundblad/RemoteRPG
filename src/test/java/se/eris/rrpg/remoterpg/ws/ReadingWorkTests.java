package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** How much work the participants' connections may make, alone and together, by a clock of the test's own. */
class ReadingWorkTests {

    private static final long MILLISECOND = 1_000_000L;
    private static final long SECOND = 1000 * MILLISECOND;
    private static final int PROCESSORS = 4;
    /** What a participant may have done at once without waiting. */
    private static final long ALL_OF_IT = ReadingWork.FIRST_AT_ONCE + ReadingWork.AT_ONCE;

    private final AtomicLong now = new AtomicLong(Long.MAX_VALUE - SECOND); // as nanoTime may, it goes past the largest
    private final ReadingWork work = new ReadingWork(now::get, PROCESSORS);
    private final UUID campaign = UUID.randomUUID();
    private final UUID anna = UUID.randomUUID();

    /** The part of a processor that so many connections get done in a minute, each waiting as long as it is told. */
    private double done(List<ReadingWork.Share> connections) {
        long piece = 5 * MILLISECOND;
        long start = now.get();
        long[] until = new long[connections.size()];
        long all = 0;
        for (long passed = 0; passed < 60 * SECOND; passed += MILLISECOND) {
            now.set(start + passed);
            for (int i = 0; i < until.length; i++) {
                if (until[i] <= passed) {
                    all += piece;
                    until[i] = passed + Math.max(piece, connections.get(i).done(piece));
                }
            }
        }
        return all / (60.0 * SECOND);
    }

    private List<ReadingWork.Share> connections(int participants, int each, boolean inOne) {
        List<ReadingWork.Share> all = new ArrayList<>();
        for (int i = 0; i < participants; i++) {
            UUID participant = UUID.randomUUID();
            for (int c = 0; c < each; c++) {
                all.add(work.share(inOne ? campaign : UUID.randomUUID(), participant));
            }
        }
        return all;
    }

    @Test
    void oneParticipantTakesAQuarterOfAProcessor_overAllTheirConnections() {
        assertThat(done(connections(1, 1, true))).isBetween(0.25, 0.3);
        assertThat(done(connections(1, 8, true))).isBetween(0.25, 0.3);
    }

    @Test
    void manyParticipantsTakeHalfOfTheProcessors_besidesTheLittleEachAlwaysHas() {
        assertThat(done(connections(40, 8, false))).isBetween(2.0, 2.0 + 0.5 + 40 * (0.002 + 1.0 / 64) + 0.2);
    }

    @Test
    void whoSendsLittleNeverWaits_howeverMuchTheOthersSend() {
        List<ReadingWork.Share> busy = connections(40, 8, false);
        for (int i = 0; i < 20; i++) {
            busy.forEach(share -> share.done(50 * MILLISECOND));
        }
        ReadingWork.Share quiet = work.share(campaign, anna);

        for (int i = 0; i < 1000; i++) {
            now.addAndGet(50 * MILLISECOND);
            assertThat(quiet.done(MILLISECOND)).isZero();
        }
    }

    @Test
    void aCampaignsParticipantsTakeLittleMoreThanThat_howeverManyTheyAre() {
        // In the first minute, with what they may do at once and what each connection does before it first waits
        assertThat(done(connections(99, 8, true))).isBetween(2.0, 2.0 + 0.25 + 99 * 0.002 + 0.2);
    }

    @Test
    void manyParticipantsOfSeveralCampaignsLeaveSomeOfTheProcessors() {
        List<ReadingWork.Share> all = new ArrayList<>();
        for (int c = 0; c < 4; c++) {
            UUID one = UUID.randomUUID();
            for (int i = 0; i < 99; i++) {
                ReadingWork.Share share = work.share(one, UUID.randomUUID());
                all.addAll(Collections.nCopies(8, share));
            }
        }

        double first = done(all);
        double later = done(all);

        double little = 396 * ReadingWork.LITTLE_AT_ONCE / (60.0 * SECOND); // what each has of the reserve at first
        assertThat(first).as("with what each may do at once").isLessThan(3.9 + little);
        assertThat(later).isBetween(2.0, 2.0 + 0.5 + 396 * 0.002 + 4 / 64.0 + 0.1);
    }

    @Test
    void whoSendsAsTheAppDoesNeverWaits_howeverMuchTheOthersOfTheCampaignSend() {
        List<ReadingWork.Share> busy = connections(99, 8, true);
        for (int i = 0; i < 20; i++) {
            busy.forEach(share -> share.done(50 * MILLISECOND));
        }
        ReadingWork.Share quiet = work.share(campaign, anna);

        for (int i = 0; i < 1000; i++) {
            now.addAndGet(100 * MILLISECOND);
            busy.forEach(share -> share.done(MILLISECOND));
            assertThat(quiet.done(MILLISECOND / 5)).isZero();
        }
        assertThat(work.share(campaign, anna).owed()).isZero();
    }

    /** What a player who drags a token takes, as measured. */
    private static final long A_MOVE = 11 * MILLISECOND / 25;

    /**
     * That a player who drags a token never waits for two minutes, while others of the campaign send without a pause
     * and more of them send so much each second, a little at a time. Not a moment: the next step of a drag comes
     * whether or not the last one was read, so short waits would add up.
     */
    @ParameterizedTest
    @CsvSource({"99, 0, 0", "63, 35, 21", "38, 60, 13.9", "0, 99, 25", "0, 99, 13.9"})
    void whoDragsATokenNeverWaits_whateverTheOthersOfTheCampaignSend(int flood, int careful, double each) {
        List<ReadingWork.Share> flooding = connections(flood, 8, true);
        List<ReadingWork.Share> sending = connections(careful, 1, true);
        ReadingWork.Share player = work.share(campaign, anna);
        long[] until = new long[flooding.size()];
        long start = now.get();

        for (long passed = 0; passed < 120 * SECOND; passed += 5 * MILLISECOND) {
            now.set(start + passed);
            for (int i = 0; i < until.length; i++) {
                if (until[i] <= passed) {
                    until[i] = passed + flooding.get(i).done(5 * MILLISECOND);
                }
            }
            if (passed % (40 * MILLISECOND) == 0) {
                sending.forEach(share -> share.done((long) (each * MILLISECOND / 25)));
                assertThat(player.done(A_MOVE)).as("after " + passed / SECOND + " s").isZero();
            }
        }
    }

    /** Much at once (a long drawing, or a machine that stood still) is not held against who drags a token after it. */
    @Test
    void whoDragsATokenAfterMuchAtOnceSoonDoesNotWait_whileAnotherCampaignFloods() {
        UUID other = UUID.randomUUID();
        List<ReadingWork.Share> flooding = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            flooding.addAll(Collections.nCopies(8, work.share(other, UUID.randomUUID())));
        }
        ReadingWork.Share player = work.share(campaign, anna);
        player.done(ALL_OF_IT + ReadingWork.PAST_AT_ONCE + 10 * MILLISECOND);
        long[] until = new long[flooding.size()];
        long start = now.get();

        for (long passed = 0; passed < 60 * SECOND; passed += 5 * MILLISECOND) {
            now.set(start + passed);
            for (int i = 0; i < until.length; i++) {
                if (until[i] <= passed) {
                    until[i] = passed + flooding.get(i).done(5 * MILLISECOND);
                }
            }
            if (passed % (40 * MILLISECOND) == 0) {
                long wait = player.done(A_MOVE);
                if (passed > 2 * ReadingWork.CALM) {
                    assertThat(wait).as("after " + passed / SECOND + " s").isZero();
                }
            }
        }
    }

    @Test
    void whoFloodedCountsAsAPlayerAgainWhileTheyPlayOn() {
        ReadingWork.Share share = work.share(campaign, anna);
        share.done(ALL_OF_IT + 2 * ReadingWork.PAST_AT_ONCE);
        for (long passed = 0; passed < 120 * SECOND; passed += 40 * MILLISECOND) {
            now.addAndGet(40 * MILLISECOND);
            share.done(A_MOVE);
        }

        assertThat(share.done(ReadingWork.AT_ONCE / 2)).isZero();
    }

    @Test
    void whoFloodedCountsAsAPlayerAgainOnlyAfterAPause() {
        ReadingWork.Share share = work.share(campaign, anna);
        share.done(ALL_OF_IT + 2 * ReadingWork.PAST_AT_ONCE);

        now.addAndGet(20 * SECOND); // their own is full again, but not what they may go past it
        assertThat(share.done(ReadingWork.AT_ONCE)).isPositive();

        now.addAndGet(200 * SECOND);
        assertThat(share.done(ReadingWork.AT_ONCE)).isZero();
    }

    @Test
    void aNewConnectionWaitsAsLongAsThoseBeforeItWereTo() {
        ReadingWork.Share share = work.share(campaign, anna);
        assertThat(share.owed()).isZero();
        share.done(ALL_OF_IT);
        assertThat(share.owed()).isZero();

        long wait = share.done(100 * MILLISECOND);

        assertThat(work.share(campaign, anna).owed()).isEqualTo(wait).isPositive();
        now.addAndGet(wait);
        assertThat(work.share(campaign, anna).owed()).isZero();
    }

    /** What the participants have themselves is there again sooner than what they took of what all share is made up. */
    @Test
    void whatACampaignHasTakenIsKept_whenAllItsConnectionsHaveClosed() {
        work.share(campaign, anna).done(ALL_OF_IT + SECOND);

        now.addAndGet(40 * SECOND);
        letGoOfWhatIsUnused();
        assertThat(work.kept()).as("the other and hers").isEqualTo(2);

        now.addAndGet(40 * SECOND);
        letGoOfWhatIsUnused();
        assertThat(work.kept()).isEqualTo(1);
    }

    private void letGoOfWhatIsUnused() {
        UUID other = UUID.randomUUID();
        for (int i = 0; i < 10; i++) {
            work.share(other, other);
            System.gc();
        }
        work.share(other, other);
    }

    @Test
    void whoSendsALittleTooMuchWaitsAMomentForTheOthers_notForAllTheyHaveSent() {
        List<ReadingWork.Share> busy = connections(99, 8, false);
        for (int i = 0; i < 20; i++) {
            busy.forEach(share -> share.done(150 * MILLISECOND));
        }
        assertThat(busy.getFirst().done(MILLISECOND)).as("who sent much").isGreaterThan(20 * SECOND);
        ReadingWork.Share share = work.share(UUID.randomUUID(), anna);

        assertThat(share.done(ReadingWork.FIRST_AT_ONCE)).isZero();
        assertThat(share.done(MILLISECOND)).as("who has taken little").isZero();
        share.done(ReadingWork.AT_ONCE);
        assertThat(share.done(MILLISECOND)).as("who has taken more").isGreaterThan(ReadingWork.MOMENT)
                .isLessThan(20 * SECOND);
    }

    @Test
    void whatWasTakenAheadOfItsTimeIsForgottenInTenMinutes() {
        List<ReadingWork.Share> busy = connections(99, 8, false);
        for (int i = 0; i < 100; i++) {
            busy.forEach(share -> share.done(150 * MILLISECOND));
        }

        now.addAndGet(601 * SECOND);

        ReadingWork.Share share = work.share(UUID.randomUUID(), anna);
        share.done(ALL_OF_IT);
        assertThat(share.done(MILLISECOND)).isEqualTo(4 * MILLISECOND);
    }

    @Test
    void whoConnectsAgainHasWhatWasLeft_whoeverConnectedMeanwhile() {
        ReadingWork.Share share = work.share(campaign, anna);
        work.share(campaign, UUID.randomUUID()); // lets go of those as good as new, which hers still is
        share.done(ALL_OF_IT);
        WeakReference<ReadingWork.Share> closed = new WeakReference<>(share);
        share = null;
        for (int i = 0; i < 10 && closed.get() != null; i++) {
            System.gc();
        }

        assertThat(work.share(campaign, anna).done(MILLISECOND)).isPositive();
    }

    @Test
    void whoConnectsAgainHasWhatWasLeft() {
        work.share(campaign, anna).done(ALL_OF_IT);
        System.gc(); // the connection's own hold on the share is gone

        assertThat(work.share(campaign, anna).done(MILLISECOND)).isPositive();
    }

    @Test
    void aConnectionOpenAllAlongHasTheSameShareAsANewOne() {
        ReadingWork.Share first = work.share(campaign, anna);
        now.addAndGet(60 * SECOND);
        work.share(campaign, UUID.randomUUID()); // lets go of those as good as new
        System.gc();

        assertThat(work.share(campaign, anna)).isSameAs(first);
    }

    @Test
    void theSharesOfWhoHasLeftAreLetGoOf() {
        for (int i = 0; i < 100; i++) {
            work.share(campaign, UUID.randomUUID()).done(MILLISECOND);
        }
        assertThat(work.kept()).isEqualTo(100);

        now.addAndGet(60 * SECOND);
        for (int i = 0; i < 100 && work.kept() > 1; i++) {
            work.share(campaign, anna);
            System.gc();
        }

        assertThat(work.kept()).isEqualTo(1);
    }

    @Test
    void whatIsAlwaysThereIsThereAgainAfterAWhile_andNoMore() {
        ReadingWork.Share share = work.share(campaign, anna);
        assertThat(share.done(ALL_OF_IT)).isZero();
        assertThat(share.done(MILLISECOND)).isEqualTo(4 * MILLISECOND);

        now.addAndGet(400 * 24 * 3600 * SECOND);

        assertThat(share.done(ALL_OF_IT)).isZero();
        assertThat(share.done(MILLISECOND)).isPositive();
    }

    /** Who waits for the others keeps what is their own: it was not used while the campaign's part was used up. */
    @Test
    void whatTheOthersHaveUsedUpIsNotTakenFromOnesOwn() {
        List<ReadingWork.Share> busy = connections(99, 1, true);
        busy.forEach(share -> share.done(ALL_OF_IT)); // all there is for the campaign at once
        ReadingWork.Share player = work.share(campaign, anna);
        assertThat(player.done(ALL_OF_IT)).as("nothing is left for the campaign").isPositive();

        now.addAndGet(SECOND); // a quarter of a second of work for the campaign, a fiftieth for one of it

        assertThat(player.done(150 * MILLISECOND)).isZero();
    }
}
