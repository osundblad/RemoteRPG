package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.zip.CRC32;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ThumbnailsTests {

    /** The start of a WebP picture, which the JDK cannot decode. */
    private static final byte[] WEBP = {'R', 'I', 'F', 'F', 0, 0, 0, 0, 'W', 'E', 'B', 'P', 1, 2, 3};

    private final Thumbnails thumbnails = new Thumbnails();

    /** The image scaled down so its shorter side is about {@code size} pixels; null when the original is served. */
    private Thumbnails.Thumbnail of(Picture image, int size) {
        return thumbnails.of(image.id(), image::data, size);
    }

    /** Making copies writes no temporary files: ImageIO keeps its buffers in memory. */
    @Test
    void imageIoWritesNoTemporaryFiles() {
        assertThat(thumbnails).isNotNull();
        assertThat(ImageIO.getUseCache()).isFalse();
    }

    @Test
    void aBigMapBecomesASmallJpegWithItsShorterSideAtTheSize() throws IOException {
        Picture map = image("image/png", encode(noise(2000, 1000, false), "png"));

        Thumbnails.Thumbnail thumbnail = of(map, 100);

        assertThat(thumbnail.contentType()).isEqualTo("image/jpeg");
        BufferedImage decoded = decode(thumbnail.data());
        assertThat(decoded.getHeight()).isEqualTo(128); // 100 is rounded up to one of the handed out sizes
        assertThat(decoded.getWidth()).isEqualTo(256);
        assertThat(thumbnail.data().length).isLessThan(map.data().length / 10);
    }

    @Test
    void transparencyIsKeptAsPng() throws IOException {
        Picture token = image("image/png", encode(noise(800, 800, true), "png"));

        Thumbnails.Thumbnail thumbnail = of(token, 64);

        assertThat(thumbnail.contentType()).isEqualTo("image/png");
        BufferedImage decoded = decode(thumbnail.data());
        assertThat(decoded.getWidth()).isEqualTo(64);
        assertThat(decoded.getColorModel().hasAlpha()).isTrue();
    }

    @Test
    void smallImagesAreNeverScaledUp() throws IOException {
        assertThat(of(image("image/png", encode(noise(40, 40, false), "png")), 128)).isNull();
    }

    @Test
    void imagesTheJdkCannotReadAreServedAsTheyAre() {
        assertThat(of(image("image/webp", WEBP), 64)).isNull();
    }

    /** Only that the original is served is remembered, never the original itself. */
    @Test
    void originalsAreNeverCached_soLargeUndecodableUploadsCannotFillTheMemory() {
        byte[] large = Arrays.copyOf(WEBP, 100_000);

        assertThat(of(image("image/webp", large), 64)).isNull();

        assertThat(thumbnails.cachedBytes()).isPositive().isLessThan(1_000);
    }

    @Test
    void anImageThatWouldTakeTooManyPixelsToDecodeIsNotDecoded() throws IOException {
        // Only the header: one pixel wide and a hundred million high. Subsampling cannot shrink the one pixel, so
        // decoding it would take a hundred million pixels. Without the limit, reading would start and fail (or run
        // out of memory with real pixel data).
        byte[] bomb = pngHeader(1, 100_000_000);

        assertThat(Thumbnails.read(bomb, 64)).isNull();
        assertThat(of(image("image/png", bomb), 64)).isNull();
    }

    @Test
    void aLargeMapIsSubsampledBelowThePixelLimit() {
        // A 20000 x 20000 map read for a 512 thumbnail skips 19 of every 20 pixels.
        int step = 20_000 / (512 * 2);
        assertThat(Thumbnails.decodedPixels(20_000, 20_000, step)).isLessThan(Thumbnails.MAX_DECODED_PIXELS);
        assertThat(Thumbnails.decodedPixels(1, 100_000_000, 1)).isGreaterThan(Thumbnails.MAX_DECODED_PIXELS);
        assertThat(Thumbnails.decodedPixels(10, 10, 3)).isEqualTo(16);
    }

    /** A request whose thread is interrupted while it waits to decode gets the original, and the next one a copy. */
    @Test
    void anInterruptedWaitServesTheOriginalOnce_andKeepsNothing() throws IOException {
        Picture map = image("image/png", encode(noise(2000, 1000, false), "png"));

        Thread.currentThread().interrupt();
        Thumbnails.Thumbnail interrupted;
        try {
            interrupted = of(map, 100);
        } finally {
            assertThat(Thread.interrupted()).isTrue();
        }

        assertThat(interrupted).isNull();
        assertThat(of(map, 100).contentType()).isEqualTo("image/jpeg");
    }

    @Test
    void anErrorWhileACopyIsMade_reachesThoseWaitingForItToo() throws Exception {
        UUID id = UUID.randomUUID();
        CountDownLatch loading = new CountDownLatch(1);
        CountDownLatch fail = new CountDownLatch(1);
        // Not closed, which would wait for those it lets wait for good when this fails
        ExecutorService threads = Executors.newFixedThreadPool(2, Thread.ofPlatform().daemon().factory());
        try {
            Future<?> first = threads.submit(() -> thumbnails.of(id, () -> {
                loading.countDown();
                awaitDone(fail);
                throw new StackOverflowError("made up");
            }, 64));
            assertThat(loading.await(10, TimeUnit.SECONDS)).isTrue();
            Thread[] second = new Thread[1];
            Future<?> other = threads.submit(() -> {
                second[0] = Thread.currentThread();
                return thumbnails.of(id, () -> new byte[0], 64);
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

    private static void awaitDone(CountDownLatch latch) {
        try {
            assertThat(latch.await(10, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Waits until the thread (once it has started) waits for something, as one that waits for another's copy does. */
    private static void waitUntilWaiting(Thread[] thread) throws InterruptedException {
        long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (thread[0] == null || thread[0].getState() != Thread.State.WAITING) {
            assertThat(System.nanoTime()).as("the second asker waits").isLessThan(until);
            Thread.sleep(5);
        }
    }

    @Test
    void theSameThumbnailIsReused() throws IOException {
        Picture map = image("image/png", encode(noise(600, 400, false), "png"));

        assertThat(of(map, 120)).isSameAs(of(map, 128));
    }

    /** A small file of a vast, empty picture: a PNG decoder would unpack every row of it, so it is never decoded. */
    @Test
    void aPictureWithMorePixelsThanCanBeDecodedSafelyIsServedAsTheOriginal() throws IOException {
        byte[] vast = pngHeader(46_000, 46_000);

        assertThat(Thumbnails.read(vast, 64)).isNull();
        assertThat(of(image("image/png", vast), 64)).isNull();
    }

    @Test
    void aCachedCopyIsServedWithoutLoadingTheOriginal() throws IOException {
        byte[] map = encode(noise(600, 400, false), "png");
        UUID id = UUID.randomUUID();
        Thumbnails.Thumbnail made = thumbnails.of(id, () -> map, 128);

        Thumbnails.Thumbnail again = thumbnails.of(id, () -> {
            throw new AssertionError("the original was loaded");
        }, 128);

        assertThat(again).isSameAs(made);
    }

    /** Many asking for the same copy at once: it is made once, from the original loaded once. */
    @Test
    void aCopyIsMadeOnceForEverybodyAskingForItAtTheSameTime() throws Exception {
        byte[] map = encode(noise(1500, 1000, false), "png");
        UUID id = UUID.randomUUID();
        AtomicInteger loads = new AtomicInteger();
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Thumbnails.Thumbnail>> asked = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int i = 0; i < 8; i++) {
                asked.add(pool.submit(() -> {
                    start.await();
                    return thumbnails.of(id, () -> {
                        loads.incrementAndGet();
                        return map;
                    }, 256);
                }));
            }
            start.countDown();
            Thumbnails.Thumbnail first = asked.getFirst().get(10, TimeUnit.SECONDS);
            for (Future<Thumbnails.Thumbnail> each : asked) {
                assertThat(each.get(10, TimeUnit.SECONDS)).isSameAs(first);
            }
        }
        assertThat(loads).hasValue(1);
    }

    /** A copy over the limit is not kept, be it a PNG or a JPEG, and the picture is served. */
    @ParameterizedTest
    @CsvSource({"800, true", "5000, false"})
    void aCopyThatIsNotSmall_isNotKept(int width, boolean alpha) throws IOException {
        Picture picture = image("image/png", encode(noise(width, 520, alpha), "png"));

        assertThat(of(picture, 512)).isNull();
        assertThat(thumbnails.cachedBytes()).isPositive().isLessThan(1_000);
        assertThat(of(picture, 64)).isNotNull();
    }

    @Test
    void aCopyJustUnderTheLimit_isKept() throws IOException {
        Thumbnails.Thumbnail copy = of(image("image/png", encode(noise(520, 520, true), "png")), 512);

        assertThat(copy).isNotNull();
        assertThat(copy.data().length).isBetween(900_000, 1024 * 1024);
    }

    /** A picture no larger than the size is served as it is; that is remembered, so it is not decoded again. */
    @Test
    void aSmallPictureIsServedAsItIs_andNotDecodedAgain() throws IOException {
        byte[] icon = encode(noise(40, 40, false), "png");
        UUID id = UUID.randomUUID();
        AtomicInteger loads = new AtomicInteger();

        for (int i = 0; i < 2; i++) {
            assertThat(thumbnails.of(id, () -> {
                loads.incrementAndGet();
                return icon;
            }, 128)).isNull();
        }

        assertThat(loads).hasValue(1);
    }

    /**
     * While both decoding turns are taken, another cold copy waits without loading its original, so many requests at
     * once hold no more originals than are decoded.
     */
    @Test
    void anOriginalIsLoadedOnlyOnceItIsTheRequestsTurnToDecode() throws Exception {
        byte[] map = encode(noise(600, 400, false), "png");
        CountDownLatch bothLoading = new CountDownLatch(Thumbnails.MAX_DECODING);
        CountDownLatch letGo = new CountDownLatch(1);
        AtomicInteger waitingLoads = new AtomicInteger();
        try (ExecutorService pool = Executors.newFixedThreadPool(Thumbnails.MAX_DECODING)) {
            List<Future<Thumbnails.Thumbnail>> taking = new ArrayList<>();
            for (int i = 0; i < Thumbnails.MAX_DECODING; i++) {
                taking.add(pool.submit(() -> thumbnails.of(UUID.randomUUID(), () -> {
                    bothLoading.countDown();
                    try {
                        letGo.await();
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                    }
                    return map;
                }, 128)));
            }
            Thread waiting;
            try {
                assertThat(bothLoading.await(10, TimeUnit.SECONDS)).isTrue();
                waiting = Thread.ofPlatform().start(() -> thumbnails.of(UUID.randomUUID(), () -> {
                    waitingLoads.incrementAndGet();
                    return map;
                }, 128));
                long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
                while (waiting.isAlive() && waiting.getState() != Thread.State.WAITING
                        && System.nanoTime() < until) {
                    Thread.onSpinWait();
                }

                assertThat(waiting.getState()).isEqualTo(Thread.State.WAITING);
                assertThat(waitingLoads).hasValue(0);
            } finally {
                letGo.countDown(); // so a failure above does not leave the pool waiting for ever
            }
            for (Future<Thumbnails.Thumbnail> each : taking) {
                assertThat(each.get(10, TimeUnit.SECONDS).contentType()).isEqualTo("image/jpeg");
            }
            waiting.join(TimeUnit.SECONDS.toMillis(10));
        }
        assertThat(waitingLoads).hasValue(1);
    }

    @Test
    void theCacheHoldsAtMostItsSize_droppingTheLeastRecentlyUsed() throws IOException {
        byte[] map = encode(noise(600, 400, false), "png");
        Thumbnails small = new Thumbnails(20_000);
        UUID first = UUID.randomUUID();
        small.of(first, () -> map, 256);
        for (int i = 0; i < 10; i++) {
            small.of(UUID.randomUUID(), () -> map, 256);
        }

        assertThat(small.cachedBytes()).isLessThanOrEqualTo(20_000);
        AtomicInteger loads = new AtomicInteger();
        small.of(first, () -> {
            loads.incrementAndGet();
            return map;
        }, 256);
        assertThat(loads).hasValue(1); // dropped, so made again
    }

    @Test
    void sizesAreRoundedUpAndCapped() {
        assertThat(Thumbnails.snap(1)).isEqualTo(64);
        assertThat(Thumbnails.snap(80)).isEqualTo(128);
        assertThat(Thumbnails.snap(256)).isEqualTo(256);
        assertThat(Thumbnails.snap(5000)).isEqualTo(512);
    }

    /** The PNG signature and a header chunk declaring the size, without any pixel data. */
    static byte[] pngHeader(int width, int height) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A});
        ByteBuffer header = ByteBuffer.allocate(17);
        header.put("IHDR".getBytes(StandardCharsets.US_ASCII)).putInt(width).putInt(height)
                .put((byte) 8).put((byte) 0).put((byte) 0).put((byte) 0).put((byte) 0); // 8-bit gray
        CRC32 crc = new CRC32();
        crc.update(header.array());
        out.write(ByteBuffer.allocate(4).putInt(13).array());
        out.write(header.array());
        out.write(ByteBuffer.allocate(4).putInt((int) crc.getValue()).array());
        return out.toByteArray();
    }

    /** A copy that is not small is stopped as it is written, rather than made whole and thrown away. */
    @Test
    void writingACopyStops_onceItIsNoLongerSmall() throws IOException {
        BufferedImage detailed = noise(1024, 1024, true);

        assertThatThrownBy(() -> Thumbnails.writePng(detailed)).isInstanceOf(UncheckedIOException.class)
                .hasRootCauseMessage("The copy is not small");
        assertThatThrownBy(() -> Thumbnails.writeJpeg(noise(2048, 2048, false)))
                .isInstanceOf(UncheckedIOException.class).hasRootCauseMessage("The copy is not small")
                // Stopped by the stream as the writer encodes, not once all of it is encoded and handed on
                .satisfies(e -> assertThat(e.getStackTrace()).extracting(StackTraceElement::getClassName)
                        .contains(Thumbnails.SmallCopyStream.class.getName())
                        .doesNotContain(Thumbnails.SmallCopy.class.getName()));
        assertThat(Thumbnails.writePng(noise(64, 64, true))).hasSizeLessThan(Thumbnails.MAX_COPY_BYTES);
    }

    @Test
    void aSmallCopyHoldsNoMoreThanASmallCopyMay() {
        Thumbnails.SmallCopy copy = new Thumbnails.SmallCopy();
        copy.write(new byte[Thumbnails.MAX_COPY_BYTES], 0, Thumbnails.MAX_COPY_BYTES);

        assertThatThrownBy(() -> copy.write(0)).isInstanceOf(UncheckedIOException.class);
        assertThat(copy.size()).isEqualTo(Thumbnails.MAX_COPY_BYTES);
    }

    /** A picture as the thumbnails get it: its id, its content type and its bytes. */
    private record Picture(UUID id, String contentType, byte[] data) {
    }

    private static Picture image(String contentType, byte[] data) {
        return new Picture(UUID.randomUUID(), contentType, data);
    }

    /** Random pixels, which compress badly, so a full-size PNG is clearly bigger than its thumbnail. */
    private static BufferedImage noise(int width, int height, boolean alpha) {
        BufferedImage image = new BufferedImage(width, height,
                alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Random random = new Random(42);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                image.setRGB(x, y, alpha ? random.nextInt() : random.nextInt() | 0xff000000);
            }
        }
        return image;
    }

    private static byte[] encode(BufferedImage image, String format) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }

    private static BufferedImage decode(byte[] data) throws IOException {
        return ImageIO.read(new ByteArrayInputStream(data));
    }

    /** A JPEG that takes many passes, each over the whole picture, is served as it is, without decoding it. */
    @ParameterizedTest
    @CsvSource({"16, true", "17, false"})
    void aJpegOfManyPassesIsServedAsTheOriginal(int passes, boolean copied) throws IOException {
        byte[] jpeg = JpegPictures.ofPasses(1024, 1024, passes);

        assertThat(JpegParts.passes(jpeg)).isEqualTo(passes);
        assertThat(Thumbnails.read(jpeg, 128) != null).isEqualTo(copied);
    }

    /** Of most a few rows are read at a time; one that sharpens as it loads is held whole until its last pass. */
    @Test
    void aLargeJpegHeldWholeIsServedAsTheOriginal() throws IOException {
        assertThat(Thumbnails.read(JpegPictures.ofPasses(8193, 8192, 1), 128)).isNull();
        assertThat(Thumbnails.read(JpegPictures.ofPasses(8192, 8192, 1), 128)).isNotNull();
        assertThat(Thumbnails.read(JpegPictures.even(8193, 8192), 128)).isNotNull();
    }
}
