package se.eris.rrpg.remoterpg.web;

import org.apache.catalina.connector.ClientAbortException;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A picture's body goes at least at a set pace once its start has gone, or is cut off. */
class PacedBodyTests {

    private static final int PACE = 1000;
    private static final Duration START = Duration.ofSeconds(30);

    private final AtomicLong now = new AtomicLong();
    private final PacedBody body = new PacedBody(new ByteArrayInputStream(new byte[100_000]), PACE, START, now::get);

    @Test
    void oneThatKeepsThePace_comesWhole() throws IOException {
        byte[] buffer = new byte[PACE];
        long read = 0;
        for (int n = body.read(buffer, 0, buffer.length); n != -1; n = body.read(buffer, 0, buffer.length)) {
            read += n;
            now.addAndGet(Duration.ofSeconds(1).toNanos());
        }

        assertThat(read).isEqualTo(100_000);
    }

    @Test
    void oneThatFallsBehindAfterTheStart_isCutOff() throws IOException {
        assertThat(body.read(new byte[10], 0, 10)).isEqualTo(10);
        now.addAndGet(START.toNanos());
        assertThat(body.read()).as("at the end of the start").isZero();
        now.addAndGet(Duration.ofSeconds(1).toNanos());

        assertThatThrownBy(() -> body.read(new byte[10], 0, 10)).isInstanceOf(ClientAbortException.class)
                .hasMessage("The picture went more slowly than it must");
    }

    /** As Spring sends a body: the pace is looked at between the writes. */
    @Test
    void sentOnInOneGo_theWritesAreTimed() {
        OutputStream slow = new ByteArrayOutputStream() {
            @Override
            public void write(byte[] b, int off, int len) {
                super.write(b, off, len);
                now.addAndGet(Duration.ofSeconds(10).toNanos());
            }
        };

        assertThatThrownBy(() -> body.transferTo(slow)).isInstanceOf(ClientAbortException.class);
    }
}
