package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

/** How long a connection waits that sends faster than {@link ReadingPace} lets it, by a clock of the test's own. */
class ReadingPaceTests {

    private static final long SECOND = 1_000_000_000L;
    private static final long MILLISECOND = 1_000_000L;
    private static final long A_SECOND = 2 * 1024 * 1024;
    private static final int PIECE = 128 * 1024;
    private static final long PIECES_AT_ONCE = A_SECOND / (128 * 1024);

    private final AtomicLong now = new AtomicLong(Long.MAX_VALUE - SECOND); // as nanoTime may, it goes past the largest
    private final ReadingPace pace = new ReadingPace(new ReadingWork(now::get, 4).share(UUID.randomUUID(), UUID.randomUUID()), A_SECOND, now::get);

    private void sendAllAtOnce() {
        for (int i = 0; i < PIECES_AT_ONCE; i++) {
            assertThat(pace.taken(PIECE)).as("piece " + i).isZero();
        }
    }

    @Test
    void whatIsSentAtOnceIsReadAtOnce_andWhatComesAfterWaitsForItsTime() {
        sendAllAtOnce();

        assertThat(pace.taken(PIECE)).isEqualTo(SECOND * 128 * 1024 / A_SECOND);
        assertThat(pace.taken(PIECE)).as("nobody waited").isEqualTo(2 * SECOND * 128 * 1024 / A_SECOND);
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
        assertThat(bytes / seconds).isBetween(A_SECOND * 0.99, A_SECOND * 1.01);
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

        assertThat((double) worked / (now.get() - start)).isBetween(0.2, 0.28);
    }

    @Test
    void theCommandsReadCountAsWork() {
        int commands = (int) ((ReadingWork.FIRST_AT_ONCE + ReadingWork.AT_ONCE) / ReadingPace.COMMAND_WORK);
        pace.begins();
        ReadingPace.commandsRead(commands);
        assertThat(pace.taken(0)).isZero();

        ReadingPace.commandsRead(commands);
        assertThat(pace.taken(0)).isGreaterThan(SECOND / 2);
        pace.ends();
    }

    @Test
    void commandsReadOnAnotherThreadCountForNobody() {
        pace.begins();
        pace.ends();

        ReadingPace.commandsRead(1_000_000);

        assertThat(pace.taken(0)).isZero();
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
    void theEndOfTheConnectionEndsTheWait_andLittleMoreIsRead() throws Exception {
        CompletableFuture<Integer> read = new CompletableFuture<>();
        Thread reader = Thread.ofVirtual().start(() -> {
            int pieces = 0;
            try {
                pace.reads();
                pace.take(1024 * 1024 * 1024); // some eight minutes' worth
                for (; pieces < 1000; pieces++) {
                    pace.take(1024 * 1024);
                }
            } catch (IOException _) {
                read.complete(pieces);
            } finally {
                pace.ends();
            }
        });
        await().until(() -> reader.getState() == Thread.State.TIMED_WAITING);

        pace.end();

        assertThat(read.get(10, TimeUnit.SECONDS)).isEqualTo(ReadingPace.AFTER_THE_END - 1);
        assertThat(reader.join(Duration.ofSeconds(10))).isTrue();
    }

    @Test
    void aThreadInterruptedAsItWaitsGoesOnAndStaysInterrupted() throws IOException {
        sendAllAtOnce();
        Thread.currentThread().interrupt();

        pace.take(100 * 1024 * 1024);

        assertThat(Thread.interrupted()).isTrue();
    }

    /** A piece that took long as the machine stood still is let be; what takes work in piece after piece is not. */
    @Test
    void littleWorkIsDoneForAConnectionWhoseEndHasBegun() throws IOException {
        pace.begins();
        pace.end();
        now.addAndGet(20 * SECOND);
        pace.take(1);

        assertThatThrownBy(() -> {
            for (int i = 1; i < ReadingPace.AFTER_THE_END; i++) {
                now.addAndGet(5 * MILLISECOND);
                pace.take(1);
            }
        }).isInstanceOf(IOException.class);
    }

    @Test
    void theClientsAnswerToTheCloseIsRead() {
        pace.begins();
        pace.end();

        assertThatCode(() -> {
            now.addAndGet(20 * SECOND); // the piece being read as the end begins
            pace.take(1);
            for (int i = 0; i < 9; i++) {
                now.addAndGet(5 * MILLISECOND);
                pace.take(1);
            }
        }).doesNotThrowAnyException();
    }
}
