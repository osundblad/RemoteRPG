package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** How long a connection waits that sends faster than {@link ReadingPace} lets it, by a clock of the test's own. */
class ReadingPaceTests {

    private static final long SECOND = 1_000_000_000L;
    private static final int PIECE = 128 * 1024;
    private static final long PIECES_AT_ONCE = ReadingPace.AT_ONCE / (128 * 1024);

    private final AtomicLong now = new AtomicLong(Long.MAX_VALUE - SECOND); // as nanoTime may, it goes past the largest
    private final ReadingPace pace = new ReadingPace(now::get);

    private void sendAllAtOnce() {
        for (int i = 0; i < PIECES_AT_ONCE; i++) {
            assertThat(pace.taken(PIECE)).as("piece " + i).isZero();
        }
    }

    @Test
    void whatIsSentAtOnceIsReadAtOnce_andWhatComesAfterWaitsForItsTime() {
        sendAllAtOnce();

        assertThat(pace.taken(PIECE)).isEqualTo(SECOND * 128 * 1024 / ReadingPace.A_SECOND);
        assertThat(pace.taken(PIECE)).as("nobody waited").isEqualTo(2 * SECOND * 128 * 1024 / ReadingPace.A_SECOND);
    }

    @Test
    void whoWaitsAsLongAsToldNeverSendsFasterThanItMay() {
        sendAllAtOnce();
        long start = now.get();
        long bytes = 0;
        for (int i = 0; i < 1000; i++) {
            now.addAndGet(pace.taken(777));
            pace.begins();
            bytes += 777;
        }

        double seconds = (now.get() - start) / (double) SECOND;
        assertThat(bytes / seconds).isBetween(ReadingPace.A_SECOND * 0.99, ReadingPace.A_SECOND * 1.01);
    }

    @Test
    void whatTakesLongWaits_howeverFewBytesItIs() {
        long piece = 4_000_000;
        for (int i = 0; i < 40; i++) {
            now.addAndGet(piece);
            assertThat(pace.taken(0)).as("piece " + i).isZero();
        }
        long start = now.get();
        long worked = 0;
        for (int i = 0; i < 1000; i++) {
            now.addAndGet(piece);
            worked += piece;
            now.addAndGet(pace.taken(0));
            pace.begins();
        }

        assertThat((double) worked / (now.get() - start)).isBetween(0.12, 0.14);
    }

    @Test
    void theTimeWaitedForTheClientIsNotCounted() {
        for (int i = 0; i < 1000; i++) {
            now.addAndGet(SECOND / 20);
            pace.begins();
            now.addAndGet(1_000_000);
            assertThat(pace.taken(500)).isZero();
        }
    }

    @Test
    void aMachineThatStoodStillCostsAClientLittle() {
        now.addAndGet(60 * SECOND);

        assertThat(pace.taken(500)).isZero();
        now.addAndGet(60 * SECOND);
        assertThat(pace.taken(500)).isZero();
    }

    @Test
    void aConnectionIdleForLongMaySendAsMuchAtOnceAsANewOne_andNoMore() {
        sendAllAtOnce();
        now.addAndGet(SECOND * 60 * 60 * 24 * 365);
        pace.begins();

        sendAllAtOnce();
        assertThat(pace.taken(PIECE)).isPositive();
    }

    @Test
    void aThreadInterruptedAsItWaitsGoesOnAndStaysInterrupted() {
        sendAllAtOnce();
        Thread.currentThread().interrupt();

        pace.take(100 * 1024 * 1024);

        assertThat(Thread.interrupted()).isTrue();
    }
}
