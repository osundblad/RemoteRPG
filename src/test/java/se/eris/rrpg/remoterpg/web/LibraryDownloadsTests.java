package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** One download at a time for each caller, and a few in all; a download that ends, or fails, makes room again. */
class LibraryDownloadsTests {

    private final CountDownLatch finish = new CountDownLatch(1);
    private final List<CompletableFuture<Void>> running = new ArrayList<>();

    @AfterEach
    void finishAll() {
        finish.countDown();
        running.forEach(CompletableFuture::join);
    }

    @Test
    void refusesASecondDownloadOfTheSameCaller_untilTheFirstEnds() throws Exception {
        LibraryDownloads downloads = new LibraryDownloads(4);
        start(downloads, "eve");

        refused(downloads, "eve", "still under way");

        finishAll();
        assertThat(ran(downloads, "eve")).isTrue();
    }

    @Test
    void refusesOneTooMany_inAll() throws Exception {
        LibraryDownloads downloads = new LibraryDownloads(2);
        start(downloads, "a");
        start(downloads, "b");

        refused(downloads, "c", "Too many downloads");

        finishAll();
        assertThat(ran(downloads, "c")).isTrue();
    }

    @Test
    void makesRoomAgain_whenADownloadFails() throws Exception {
        LibraryDownloads downloads = new LibraryDownloads(1);

        assertThatThrownBy(() -> downloads.run(caller("eve"), () -> {
            throw new IOException("the client went away");
        })).isInstanceOf(IOException.class);

        assertThat(ran(downloads, "eve")).isTrue();
    }

    /** Starts a download of the caller that runs until the test ends, once it is under way. */
    private void start(LibraryDownloads downloads, String who) throws InterruptedException {
        CountDownLatch started = new CountDownLatch(1);
        running.add(CompletableFuture.runAsync(() -> {
            try {
                downloads.run(caller(who), () -> {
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
        downloads.run(caller(who), () -> ran.set(true));
        return ran.get();
    }

    private static void refused(LibraryDownloads downloads, String who, String message) {
        assertThatThrownBy(() -> downloads.run(caller(who), () -> {
        })).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
            assertThat(e.getReason()).contains(message);
        });
    }

    private static Principal caller(String name) {
        return () -> name;
    }
}
