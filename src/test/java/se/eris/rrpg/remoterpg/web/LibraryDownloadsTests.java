package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.util.unit.DataSize;
import org.springframework.web.server.ResponseStatusException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * One download at a time for each caller, and a number in all; each ends when it goes on too long or too slowly, and a
 * download that ends, or fails, makes room again.
 */
class LibraryDownloadsTests {

    private static final Duration TIME = Duration.ofMinutes(20);
    private static final DataSize PACE = DataSize.ofKilobytes(64);

    private final CountDownLatch finish = new CountDownLatch(1);
    private final List<CompletableFuture<Void>> running = new ArrayList<>();
    private final AtomicLong now = new AtomicLong();

    @AfterEach
    void finishAll() {
        finish.countDown();
        running.forEach(CompletableFuture::join);
    }

    @Test
    void refusesASecondDownloadOfTheSameCaller_untilTheFirstEnds() throws Exception {
        LibraryDownloads downloads = downloads(4);
        start(downloads, "eve");

        refused(downloads, "eve", "still under way");

        finishAll();
        assertThat(ran(downloads, "eve")).isTrue();
    }

    @Test
    void refusesOneTooMany_inAll() throws Exception {
        LibraryDownloads downloads = downloads(2);
        start(downloads, "a");
        start(downloads, "b");

        refused(downloads, "c", "Too many downloads");

        finishAll();
        assertThat(ran(downloads, "c")).isTrue();
    }

    @Test
    void makesRoomAgain_whenADownloadFails() throws Exception {
        LibraryDownloads downloads = downloads(1);

        assertThatThrownBy(() -> downloads.run("eve", ByteArrayOutputStream::new, out -> {
            throw new IOException("the client went away");
        })).isInstanceOf(IOException.class);

        assertThat(ran(downloads, "eve")).isTrue();
    }

    @Test
    void endsADownload_thatGoesOnLongerThanItMay_howeverFast() {
        LibraryDownloads downloads = downloads(1);

        assertThatThrownBy(() -> downloads.run("eve", ByteArrayOutputStream::new, out -> {
            for (int minute = 0; minute <= TIME.toMinutes(); minute++) {
                out.write(new byte[(int) PACE.toBytes() * 120]);
                now.addAndGet(Duration.ofMinutes(1).toNanos());
            }
            out.write(1);
        })).isInstanceOf(IOException.class).hasMessageContaining("longer");
    }

    @Test
    void endsADownload_thatGoesMoreSlowlyThanThePace_afterItsStart() throws IOException {
        LibraryDownloads downloads = downloads(1);
        ByteArrayOutputStream body = new ByteArrayOutputStream();

        assertThatThrownBy(() -> downloads.run("eve", () -> body, out -> {
            out.write(new byte[10]);
            now.addAndGet(LibraryDownloads.START.toNanos());
            out.write(new byte[10]);
            now.addAndGet(Duration.ofSeconds(1).toNanos());
            out.write(new byte[10]);
        })).isInstanceOf(IOException.class).hasMessageContaining("slowly");

        assertThat(body.size()).isEqualTo(30);
        assertThat(ran(downloads, "eve")).isTrue();
    }

    @Test
    void writesABigPiece_aChunkAtATime_lookingAtThePaceBetween() {
        LibraryDownloads downloads = downloads(1);
        ByteArrayOutputStream body = new ByteArrayOutputStream();

        assertThatThrownBy(() -> downloads.run("eve", () -> body, out -> {
            out.write(1);
            now.addAndGet(LibraryDownloads.START.plusSeconds(1).toNanos());
            out.write(new byte[LibraryDownloads.CHUNK * 4]);
        })).isInstanceOf(IOException.class);

        assertThat(body.size()).isEqualTo(1 + LibraryDownloads.CHUNK);
    }

    @Test
    void countsTheTime_fromTheFirstByte_notWhatIsMadeReadyBefore() throws IOException {
        LibraryDownloads downloads = downloads(1);
        ByteArrayOutputStream body = new ByteArrayOutputStream();

        downloads.run("eve", () -> body, out -> {
            now.addAndGet(TIME.plus(LibraryDownloads.START).toNanos());
            out.write(new byte[(int) PACE.toBytes()]);
            now.addAndGet(Duration.ofSeconds(1).toNanos());
            out.write(new byte[(int) PACE.toBytes()]);
        });

        assertThat(body.size()).isEqualTo(2 * PACE.toBytes());
    }

    @Test
    void countsABrowsersCampaignLogins_asOneCaller() {
        MockHttpServletRequest first = new MockHttpServletRequest();
        first.getSession(true);
        MockHttpServletRequest other = new MockHttpServletRequest();

        assertThat(LibraryDownloads.callerOf(first, () -> "login 1"))
                .isEqualTo(LibraryDownloads.callerOf(first, () -> "login 2"))
                .startsWith("s:");
        assertThat(LibraryDownloads.callerOf(other, () -> "login 1")).isEqualTo("p:login 1");
    }

    private LibraryDownloads downloads(int atOnce) {
        return new LibraryDownloads(atOnce, TIME, PACE, now::get);
    }

    /** Starts a download of the caller that runs until the test ends, once it is under way. */
    private void start(LibraryDownloads downloads, String who) throws InterruptedException {
        CountDownLatch started = new CountDownLatch(1);
        running.add(CompletableFuture.runAsync(() -> {
            try {
                downloads.run(who, ByteArrayOutputStream::new, out -> {
                    started.countDown();
                    try {
                        finish.await();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                });
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }));
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
    }

    private static boolean ran(LibraryDownloads downloads, String who) throws IOException {
        AtomicBoolean ran = new AtomicBoolean();
        downloads.run(who, ByteArrayOutputStream::new, out -> ran.set(true));
        return ran.get();
    }

    private static void refused(LibraryDownloads downloads, String who, String message) {
        assertThatThrownBy(() -> downloads.run(who, ByteArrayOutputStream::new, out -> {
        })).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
            assertThat(e.getReason()).contains(message);
        });
    }
}
