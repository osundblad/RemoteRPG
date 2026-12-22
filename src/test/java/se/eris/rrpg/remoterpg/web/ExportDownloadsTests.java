package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import org.apache.catalina.connector.ClientAbortException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.util.unit.DataSize;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.UserAccess;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The archives under way (a campaign, a map, a table project): one at a time for each caller, a few in all, and no
 * more bytes in their files on the server's disk than allowed, each file deleted once it is sent or has failed.
 */
class ExportDownloadsTests {

    private static final Instant NOW = Instant.parse("2026-12-22T12:00:00Z");
    private static final Duration TIME = Duration.ofHours(1);
    /** An address that stands for many people, such as Docker Desktop's gateway. */
    private static final String SHARED = "192.168.65.1";

    @TempDir
    Path folder;

    private final UserAccess users = mock(UserAccess.class);

    @BeforeEach
    void nobodySignedIn() {
        when(users.currentUserId(any())).thenReturn(Optional.empty());
    }

    @Test
    void sendsTheArchiveWithItsSize_andKeepsNoFile() throws IOException {
        ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));
        MockHttpServletResponse response = new MockHttpServletResponse();

        exports.send(browser(), response, "Lost Mine.rrpg.zip", out -> out.write(bytes(10)));

        assertThat(response.getContentType()).isEqualTo("application/zip");
        assertThat(response.getHeader("Content-Disposition")).contains("Lost Mine.rrpg.zip");
        assertThat(response.getContentAsByteArray()).isEqualTo(bytes(10));
        assertThat(response.getContentLengthLong()).isEqualTo(10);
        assertThat(files()).isEmpty();
    }

    @Nested
    class OneAtATime {

        @Test
        void forEachBrowser() throws IOException {
            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));
            MockHttpServletRequest browser = browser();

            exports.send(browser, new MockHttpServletResponse(), "a.zip",
                    out -> assertRefused(() -> exports.send(browser, new MockHttpServletResponse(), "b.zip",
                            again -> again.write(1)), HttpStatus.TOO_MANY_REQUESTS,
                            "Your last download is still under way; wait for it to finish"));
            exports.send(browser, new MockHttpServletResponse(), "c.zip", out -> out.write(1));
        }

        @Test
        void forEachUser_inAllTheirBrowsers() throws IOException {
            when(users.currentUserId(any())).thenReturn(Optional.of(UUID.randomUUID()));
            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));

            exports.send(browser(), new MockHttpServletResponse(), "a.zip",
                    out -> assertRefused(() -> exports.send(browser(), new MockHttpServletResponse(), "b.zip",
                            again -> again.write(1)), HttpStatus.TOO_MANY_REQUESTS,
                            "Your last download is still under way; wait for it to finish"));
        }

        @Test
        void forEachAddress_withoutASignIn_howeverManyBrowsers() throws IOException {
            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));
            MockHttpServletRequest first = browser();
            MockHttpServletRequest second = browser();
            MockHttpServletRequest elsewhere = browser();
            elsewhere.setRemoteAddr("192.0.2.7");

            exports.send(first, new MockHttpServletResponse(), "a.zip", out -> {
                assertRefused(() -> exports.send(second, new MockHttpServletResponse(), "b.zip",
                        again -> again.write(1)), HttpStatus.TOO_MANY_REQUESTS,
                        "Your last download is still under way; wait for it to finish");
                exports.send(elsewhere, new MockHttpServletResponse(), "c.zip", other -> other.write(1));
            });
        }

        @Test
        void forEachBrowser_atAnAddressThatStandsForMany() throws IOException {
            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));
            MockHttpServletRequest first = browser();
            first.setRemoteAddr(SHARED);
            MockHttpServletRequest second = browser();
            second.setRemoteAddr(SHARED);

            exports.send(first, new MockHttpServletResponse(), "a.zip", out -> {
                exports.send(second, new MockHttpServletResponse(), "b.zip", other -> other.write(1));
                assertRefused(() -> exports.send(first, new MockHttpServletResponse(), "c.zip",
                        again -> again.write(1)), HttpStatus.TOO_MANY_REQUESTS,
                        "Your last download is still under way; wait for it to finish");
            });
        }

        @Test
        void aFewInAll() throws IOException {
            ExportDownloads exports = exports(1, DataSize.ofKilobytes(1));
            MockHttpServletRequest elsewhere = browser();
            elsewhere.setRemoteAddr("192.0.2.7");

            exports.send(browser(), new MockHttpServletResponse(), "a.zip",
                    out -> assertRefused(() -> exports.send(elsewhere, new MockHttpServletResponse(), "b.zip",
                            again -> again.write(1)), HttpStatus.TOO_MANY_REQUESTS,
                            "Too many downloads under way; try again in a moment"));
        }
    }

    @Nested
    class OnTheDisk {

        @Test
        void anArchiveLargerThanItsShare_isRefused_andItsFileDeleted() throws IOException {
            ExportDownloads exports = exports(2, DataSize.ofMegabytes(10));

            assertRefused(() -> exports.send(browser(), new MockHttpServletResponse(), "a.zip",
                    out -> out.write(new byte[(int) DataSize.ofMegabytes(5).toBytes() + 1])),
                    HttpStatus.INSUFFICIENT_STORAGE, "This archive is larger than the server sends (5 MB)");

            assertThat(files()).isEmpty();
            exports.send(browser(), new MockHttpServletResponse(), "b.zip",
                    out -> out.write(new byte[(int) DataSize.ofMegabytes(5).toBytes()]));
        }

        @Test
        void oneArchiveAtItsShare_leavesRoomForTheOthers() throws IOException {
            ExportDownloads exports = exports(4, DataSize.ofBytes(1000));
            MockHttpServletRequest other = browser();
            other.setRemoteAddr("192.0.2.7");

            exports.send(browser(), new MockHttpServletResponse(), "a.zip", out -> {
                out.write(bytes(250));
                exports.send(other, new MockHttpServletResponse(), "b.zip", again -> {
                    again.write(bytes(250));
                    assertThat(files()).as("the files of the two under way").hasSize(2);
                });
            });

            assertThat(files()).isEmpty();
        }

        @Test
        void aFailedArchive_leavesNoFile() throws IOException {
            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));

            assertThatThrownBy(() -> exports.send(browser(), new MockHttpServletResponse(), "a.zip", out -> {
                out.write(bytes(5));
                throw new IOException("the export failed");
            })).hasMessage("the export failed");

            assertThat(files()).isEmpty();
        }

        @Test
        void anArchiveTheBrowserStopsReading_leavesNoFile() throws IOException {
            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));
            MockHttpServletResponse response = new MockHttpServletResponse() {
                @Override
                public ServletOutputStream getOutputStream() {
                    return new BrokenOff();
                }
            };

            assertThatThrownBy(() -> exports.send(browser(), response, "a.zip", out -> out.write(bytes(10))))
                    .isInstanceOf(ClientAbortException.class);

            assertThat(files()).isEmpty();
        }

        @Test
        void thoseLeftBehindByAStoppedServer_areDeletedAtTheStart() throws IOException {
            Path old = file(ExportDownloads.PREFIX + "old.zip", NOW.minus(TIME).minus(Duration.ofHours(2)));
            Path recent = file(ExportDownloads.PREFIX + "recent.zip", NOW.minus(Duration.ofMinutes(5)));
            Path other = file("someone-else.zip", NOW.minus(Duration.ofDays(2)));

            exports(4, DataSize.ofKilobytes(1));

            assertThat(old).doesNotExist();
            assertThat(recent).exists();
            assertThat(other).exists();
        }

        @Test
        void thoseLeftBehindWhileTheServerRuns_areDeletedWithinTheHour() throws IOException {
            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));
            Path old = file(ExportDownloads.PREFIX + "old.zip", NOW.minus(TIME).minus(Duration.ofHours(2)));
            Path recent = file(ExportDownloads.PREFIX + "recent.zip", NOW.minus(Duration.ofMinutes(5)));

            exports.deleteLeftBehind();

            assertThat(old).doesNotExist();
            assertThat(recent).exists();
        }

        @Test
        void aFolderNoArchiveCanBeWrittenIn_stopsTheStart() {
            Path missing = folder.resolve("missing");

            assertThatThrownBy(() -> new ExportDownloads(4, TIME, DataSize.ofKilobytes(64), DataSize.ofKilobytes(1),
                    Set.of(), users, missing, System::nanoTime, Clock.fixed(NOW, ZoneOffset.UTC)))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessage("No archive can be written in " + missing);
        }

        @Test
        void oneLeftBehindThatCannotBeDeleted_keepsNoneFromStarting() throws IOException {
            Path stuck = Files.createDirectory(folder.resolve(ExportDownloads.PREFIX + "stuck.zip"));
            Files.write(stuck.resolve("inside"), bytes(3));
            Files.setLastModifiedTime(stuck, FileTime.from(NOW.minus(Duration.ofDays(1))));
            Path old = file(ExportDownloads.PREFIX + "old.zip", NOW.minus(Duration.ofDays(1)));

            ExportDownloads exports = exports(4, DataSize.ofKilobytes(1));

            assertThat(stuck).exists();
            assertThat(old).doesNotExist();
            exports.send(browser(), new MockHttpServletResponse(), "a.zip", out -> out.write(1));
        }
    }

    private ExportDownloads exports(int atOnce, DataSize onDisk) {
        return new ExportDownloads(atOnce, TIME, DataSize.ofKilobytes(64), onDisk, Set.of(" " + SHARED + " ", ""),
                users, folder, System::nanoTime, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    /** A request from a browser of its own. */
    private static MockHttpServletRequest browser() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(new MockHttpSession());
        return request;
    }

    private static byte[] bytes(int count) {
        return "x".repeat(count).getBytes(StandardCharsets.US_ASCII);
    }

    private Path file(String name, Instant modified) throws IOException {
        Path file = Files.write(folder.resolve(name), bytes(3));
        Files.setLastModifiedTime(file, FileTime.from(modified));
        return file;
    }

    private List<Path> files() throws IOException {
        try (Stream<Path> files = Files.list(folder)) {
            return files.toList();
        }
    }

    private static void assertRefused(ThrowingRunnable call, HttpStatus status, String reason) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).isEqualTo(status);
            assertThat(e.getReason()).isEqualTo(reason);
        });
    }

    /** A response's body whose browser has gone: every write fails. */
    private static final class BrokenOff extends ServletOutputStream {
        @Override
        public void write(int b) throws IOException {
            throw new IOException("Broken pipe");
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            throw new IOException("Broken pipe");
        }

        @Override
        public boolean isReady() {
            return true;
        }

        @Override
        public void setWriteListener(WriteListener listener) {
            throw new UnsupportedOperationException();
        }
    }

    @FunctionalInterface
    private interface ThrowingRunnable {
        void run() throws IOException;
    }
}
