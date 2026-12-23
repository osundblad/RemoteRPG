package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.repository.ImageDataRepository;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The width and height of pictures are read from the start of their bytes once, and kept: asked again, the database is
 * not asked again. All of the bytes are read only when the start does not hold the header.
 */
class ImageDimensionsTests {

    private final ImageDataRepository imageData = mock(ImageDataRepository.class);
    private final ImageDimensions dimensions = new ImageDimensions(imageData);

    @Test
    void aPictureIsMeasuredFromTheStartOfItsBytes_once() {
        UUID id = UUID.randomUUID();
        byte[] png = png(300, 200);
        startsAre(Map.of(id, png));

        assertThat(dimensions.of(List.of(id))).containsEntry(id, new ImageDimensions.Dimensions(300, 200));
        assertThat(dimensions.of(List.of(id, id))).containsOnlyKeys(id);

        verify(imageData, times(1)).startsOf(anyCollection(), anyInt());
        verify(imageData, never()).bytesById(any());
    }

    @Test
    void aPictureWhoseHeaderIsNotInItsStart_isMeasuredFromAllOfIt() {
        UUID id = UUID.randomUUID();
        byte[] whole = png(64, 48);
        byte[] start = Arrays.copyOf(whole, 8); // the signature, without the header that follows it
        when(imageData.startsOf(anyCollection(), anyInt()))
                .thenReturn(List.<Object[]>of(new Object[]{id, whole.length, start}));
        when(imageData.bytesById(id)).thenReturn(Optional.of(whole));

        assertThat(dimensions.of(List.of(id))).containsEntry(id, new ImageDimensions.Dimensions(64, 48));
        assertThat(dimensions.of(List.of(id))).containsOnlyKeys(id);

        verify(imageData, times(1)).bytesById(id);
    }

    /** Many listings at once of a campaign whose picture's header is not in its start load it once, not each. */
    @Test
    void aPictureAskedForByManyAtOnce_isReadWholeOnce() throws Exception {
        UUID id = UUID.randomUUID();
        byte[] whole = png(64, 48);
        byte[] start = Arrays.copyOf(whole, 8);
        when(imageData.startsOf(anyCollection(), anyInt()))
                .thenReturn(List.<Object[]>of(new Object[]{id, whole.length, start}));
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(1);
        when(imageData.bytesById(id)).thenAnswer(_ -> {
            reading.countDown();
            assertThat(done.await(10, TimeUnit.SECONDS)).isTrue();
            return Optional.of(whole);
        });

        try (ExecutorService threads = Executors.newFixedThreadPool(2)) {
            Future<Map<UUID, ImageDimensions.Dimensions>> first = threads.submit(() -> dimensions.of(List.of(id)));
            assertThat(reading.await(10, TimeUnit.SECONDS)).isTrue();
            Thread[] second = new Thread[1];
            Future<Map<UUID, ImageDimensions.Dimensions>> other = threads.submit(() -> {
                second[0] = Thread.currentThread();
                return dimensions.of(List.of(id));
            });
            waitUntilWaiting(second);
            done.countDown();

            assertThat(first.get(10, TimeUnit.SECONDS)).containsEntry(id, new ImageDimensions.Dimensions(64, 48));
            assertThat(other.get(10, TimeUnit.SECONDS)).containsEntry(id, new ImageDimensions.Dimensions(64, 48));
        }
        verify(imageData, times(1)).bytesById(id);
    }

    @Test
    void anErrorWhileAPictureIsRead_reachesThoseWaitingForItToo() throws Exception {
        UUID id = UUID.randomUUID();
        when(imageData.startsOf(anyCollection(), anyInt()))
                .thenReturn(List.<Object[]>of(new Object[]{id, 1000, new byte[8]}));
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch fail = new CountDownLatch(1);
        when(imageData.bytesById(id)).thenAnswer(_ -> {
            reading.countDown();
            assertThat(fail.await(10, TimeUnit.SECONDS)).isTrue();
            throw new StackOverflowError("made up");
        });

        // Not closed, which would wait for those it lets wait for good when this fails
        ExecutorService threads = Executors.newFixedThreadPool(2, Thread.ofPlatform().daemon().factory());
        try {
            Future<?> first = threads.submit(() -> dimensions.of(List.of(id)));
            assertThat(reading.await(10, TimeUnit.SECONDS)).isTrue();
            Thread[] second = new Thread[1];
            Future<?> other = threads.submit(() -> {
                second[0] = Thread.currentThread();
                return dimensions.of(List.of(id));
            });
            waitUntilWaiting(second);
            fail.countDown();

            for (Future<?> asker : List.of(first, other)) {
                assertThatThrownBy(() -> asker.get(5, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class)
                        .hasRootCauseInstanceOf(StackOverflowError.class);
            }
        } finally {
            threads.shutdownNow();
        }
    }

    /** Waits until the thread (once it has started) waits for something, as one that waits for another's read does. */
    private static void waitUntilWaiting(Thread[] thread) throws InterruptedException {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (thread[0] == null || thread[0].getState() != Thread.State.WAITING) {
            assertThat(System.nanoTime()).as("the second asker waits").isLessThan(until);
            Thread.sleep(5);
        }
    }

    @Test
    void bytesThatAreNoPicture_areLeftOut_andNotReadAgain() {
        UUID id = UUID.randomUUID();
        byte[] notPicture = {1, 2, 3};
        startsAre(Map.of(id, notPicture));

        assertThat(dimensions.of(List.of(id))).isEmpty();
        assertThat(dimensions.of(List.of(id))).isEmpty();

        verify(imageData, times(1)).startsOf(anyCollection(), anyInt());
        verify(imageData, never()).bytesById(any()); // the start was all there is
    }

    @Test
    void bytesGoneMeanwhile_areLeftOut() {
        UUID gone = UUID.randomUUID();
        when(imageData.startsOf(anyCollection(), anyInt())).thenReturn(List.of());

        assertThat(dimensions.of(Arrays.asList(gone, null))).isEmpty();
    }

    @Test
    void manyPictures_areReadInBatches_ofOnlyThoseNotKnownYet() {
        List<UUID> ids = IntStream.range(0, 450).mapToObj(i -> UUID.randomUUID()).toList();
        List<Collection<UUID>> asked = new ArrayList<>();
        byte[] png = png(2, 2);
        when(imageData.startsOf(anyCollection(), anyInt())).thenAnswer(call -> {
            Collection<UUID> batch = call.getArgument(0);
            asked.add(List.copyOf(batch));
            return batch.stream().map(id -> new Object[]{id, png.length, png}).toList();
        });

        assertThat(dimensions.of(ids.subList(0, 10))).hasSize(10);
        assertThat(dimensions.of(ids)).hasSize(450);

        assertThat(asked).extracting(Collection::size).containsExactly(10, 200, 200, 40);
        verify(imageData, times(4)).startsOf(anyCollection(), eq(ImageDimensions.START_LENGTH));
    }

    private void startsAre(Map<UUID, byte[]> starts) {
        when(imageData.startsOf(anyCollection(), anyInt())).thenReturn(starts.entrySet().stream()
                .map(e -> new Object[]{e.getKey(), e.getValue().length, e.getValue()}).toList());
    }

    private static byte[] png(int width, int height) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            ImageIO.write(new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB), "png", out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
