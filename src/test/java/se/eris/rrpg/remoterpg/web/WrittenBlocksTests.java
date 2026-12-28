package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What is written in blocks comes back as it was, and is counted before it takes memory. */
class WrittenBlocksTests {

    private static final int BLOCK = WrittenBlocks.BLOCK;

    @ParameterizedTest
    @ValueSource(ints = {0, 1, BLOCK - 1, BLOCK, BLOCK + 1, 3 * BLOCK, 3 * BLOCK + 17})
    void whatIsWrittenIsRead(int size) throws IOException {
        byte[] bytes = new byte[size];
        new Random(1).nextBytes(bytes);
        WrittenBlocks blocks = new WrittenBlocks(_ -> {
        });
        for (int at = 0; at < size; at += 10_000) {
            blocks.write(bytes, at, Math.min(10_000, size - at));
        }

        assertThat(blocks.size()).isEqualTo(size);
        assertThat(blocks.read().readAllBytes()).isEqualTo(bytes);
    }

    @Test
    void aByteAtATime() throws IOException {
        WrittenBlocks blocks = new WrittenBlocks(_ -> {
        });
        blocks.write(200);
        blocks.write(7);

        InputStream read = blocks.read();
        assertThat(read.read()).isEqualTo(200);
        assertThat(read.read(new byte[0])).isZero();
        assertThat(read.read()).isEqualTo(7);
        assertThat(read.read()).isEqualTo(-1);
    }

    @Test
    void eachBlockIsToldOfFirst_andMayBeRefused() {
        List<Long> told = new ArrayList<>();
        WrittenBlocks blocks = new WrittenBlocks(bytes -> {
            told.add(bytes);
            if (bytes > 2 * BLOCK) {
                throw new IllegalStateException("no room");
            }
        });

        assertThatThrownBy(() -> blocks.write(new byte[5 * BLOCK])).hasMessage("no room");

        assertThat(told).containsExactly((long) BLOCK, 2L * BLOCK, 3L * BLOCK);
        assertThat(blocks.size()).isEqualTo(2 * BLOCK);
    }
}
