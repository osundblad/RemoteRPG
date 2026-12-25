package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;

/**
 * Small copies of stored images for lists (image search, token list, administration), so a search that matches twenty
 * map backgrounds does not download twenty full-size maps. Stored images never change, so the copies are cached.
 * WebP, which the JDK cannot decode, anything that fails to decode, images too large to decode safely (more than
 * {@link #MAX_SOURCE_PIXELS} in all, or {@link #MAX_DECODED_PIXELS} even when subsampled), JPEGs that take too many
 * passes ({@link #MAX_PASSES}) or too much memory for them ({@link #MAX_HELD_PIXELS}), and those whose copy would
 * not be small ({@link #MAX_COPY_BYTES}) have no copy, and the original is served; the cache remembers that too, so
 * such an image is not tried again, and only ever holds small copies.
 * <p>
 * Decoding is costly in time and memory, so each copy is made once even when it is asked for by many at the same
 * moment, at most {@link #MAX_DECODING} are made at a time, and the cache holds at most {@link #MAX_CACHED_BYTES}.
 * The original is loaded only when a copy has to be made, and once a request may decode: those waiting their turn hold
 * no originals, and none is kept once it is decoded (one that is to be served is read anew, a piece at a time, see
 * {@link PicturePieces}).
 */
@Component
public class Thumbnails {

    static {
        // ImageIO buffers the streams it writes (and reads) in a temporary file unless told not to: a file for every
        // copy made. The pictures are a few megabytes at most, which memory holds well.
        ImageIO.setUseCache(false);
    }

    /** The sizes handed out; a request is rounded up to one of them, which keeps the cache small. */
    static final int[] SIZES = {64, 128, 256, 512};
    /** What the cached copies may take together unless told otherwise, each entry counting at least 200 bytes. */
    static final long MAX_CACHED_BYTES = 64L * 1024 * 1024;
    private static final long ENTRY_BYTES = 200;
    /** The largest copy kept: more than most take, and little enough to send whole. */
    static final int MAX_COPY_BYTES = 1024 * 1024;
    /** How many copies are made at the same time; more wait their turn. */
    static final int MAX_DECODING = 2;
    private static final float JPEG_QUALITY = 0.85f;
    /**
     * The most pixels decoded for a thumbnail (about 64 MB as ARGB). Subsampling keeps a large map well below it; only
     * an image with an extreme shape, such as one pixel wide and a hundred million high, cannot be brought under it.
     */
    static final long MAX_DECODED_PIXELS = 16_000_000;
    /**
     * The most pixels an image may have in all to be decoded: a PNG decoder unpacks every row even when it keeps few
     * of them, so a small file of a vast, empty picture would take minutes. Uploads are no larger than this (see
     * ImageService#MAX_SIDE).
     */
    static final long MAX_SOURCE_PIXELS = (long) ImageService.MAX_SIDE * ImageService.MAX_SIDE;

    /** The most passes over a JPEG's data for a copy: each goes over the whole picture. Most take ten or fewer. */
    static final int MAX_PASSES = 16;
    /**
     * The most pixels a JPEG may have that is held whole until its last pass, at six bytes a pixel however few are
     * kept ({@link JpegParts#isHeldWhole}): 8192 by 8192.
     */
    static final long MAX_HELD_PIXELS = 8_192L * 8_192;

    public record Thumbnail(String contentType, byte[] data) {
    }

    /** Remembered for an image whose copy is the original itself. */
    private static final Thumbnail ORIGINAL = new Thumbnail(null, new byte[0]);
    /** Not made, as the thread was interrupted while waiting its turn: the original this once, and nothing kept. */
    private static final Thumbnail NOT_MADE = new Thumbnail(null, new byte[0]);

    private record Key(UUID imageId, int size) {
    }

    private final LinkedHashMap<Key, Thumbnail> cache = new LinkedHashMap<>(64, 0.75f, true);
    private final long maxCachedBytes;
    private long cachedBytes;
    private final ConcurrentMap<Key, CompletableFuture<Thumbnail>> making = new ConcurrentHashMap<>();
    private final Semaphore decoding = new Semaphore(MAX_DECODING, true);

    public Thumbnails() {
        this(MAX_CACHED_BYTES);
    }

    /** With a cache of {@code maxCachedBytes}, for tests. */
    Thumbnails(long maxCachedBytes) {
        this.maxCachedBytes = maxCachedBytes;
    }

    /**
     * A picture known by {@code id} (a campaign's image or a library image; their ids never collide) scaled down so
     * its shorter side is about {@code size} pixels, never scaled up; null when the original is to be served instead.
     * {@code original} loads the picture, which is done only when the copy is not cached.
     */
    public @Nullable Thumbnail of(UUID id, Supplier<byte[]> original, int size) {
        Key key = new Key(id, snap(size));
        Thumbnail cached;
        synchronized (cache) {
            cached = cache.get(key);
        }
        Thumbnail copy = cached == null ? make(key, original) : cached;
        return copy == ORIGINAL ? null : copy;
    }

    /** Makes the copy, or {@link #ORIGINAL}, once for everybody who asks for it meanwhile, and caches it. */
    private @NonNull Thumbnail make(Key key, Supplier<byte[]> original) {
        CompletableFuture<Thumbnail> mine = new CompletableFuture<>();
        CompletableFuture<Thumbnail> running = making.putIfAbsent(key, mine);
        if (running != null) {
            try {
                return running.join();
            } catch (CompletionException e) {
                throw e.getCause() instanceof RuntimeException cause ? cause : e;
            }
        }
        try {
            Thumbnail made = decodeInTurn(original, key.size());
            if (made == NOT_MADE) {
                mine.complete(ORIGINAL);
                return ORIGINAL;
            }
            Thumbnail kept = made == null ? ORIGINAL : made;
            remember(key, kept);
            mine.complete(kept);
            return kept;
        } catch (RuntimeException | Error e) {
            // Those waiting hear of an Error too
            mine.completeExceptionally(e);
            throw e;
        } finally {
            making.remove(key, mine);
        }
    }

    /**
     * Loads the original and makes the copy once it is this request's turn, so those waiting hold no originals; the
     * copy is null when the original is to be served, and {@link #NOT_MADE} when the wait was interrupted.
     */
    private @Nullable Thumbnail decodeInTurn(Supplier<byte[]> original, int size) {
        try {
            decoding.acquire();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return NOT_MADE;
        }
        try {
            return make(original.get(), size);
        } finally {
            decoding.release();
        }
    }

    private void remember(Key key, Thumbnail thumbnail) {
        synchronized (cache) {
            Thumbnail replaced = cache.put(key, thumbnail);
            if (replaced != null) {
                cachedBytes -= bytes(replaced);
            }
            cachedBytes += bytes(thumbnail);
            Iterator<Thumbnail> eldest = cache.values().iterator();
            while (cachedBytes > maxCachedBytes && eldest.hasNext()) {
                cachedBytes -= bytes(eldest.next());
                eldest.remove();
            }
        }
    }

    private static long bytes(Thumbnail thumbnail) {
        return Math.max(ENTRY_BYTES, thumbnail.data().length);
    }

    /** What the cache holds now, in bytes as {@link #MAX_CACHED_BYTES} counts them. */
    long cachedBytes() {
        synchronized (cache) {
            return cachedBytes;
        }
    }

    static int snap(int size) {
        for (int s : SIZES) {
            if (size <= s) {
                return s;
            }
        }
        return SIZES[SIZES.length - 1];
    }

    /** A smaller copy of the image; null when the original should be served instead. */
    private static @Nullable Thumbnail make(byte[] original, int size) {
        try {
            BufferedImage source = read(original, size);
            if (source == null) {
                return null;
            }
            int shorter = Math.min(source.getWidth(), source.getHeight());
            if (shorter <= size) {
                return null; // no smaller than the original: serve that
            }
            double scale = (double) size / shorter;
            int width = Math.max(1, (int) Math.round(source.getWidth() * scale));
            int height = Math.max(1, (int) Math.round(source.getHeight() * scale));
            boolean alpha = source.getColorModel().hasAlpha();
            BufferedImage scaled = new BufferedImage(width, height,
                    alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
            Graphics2D g = scaled.createGraphics();
            try {
                g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
                g.drawImage(source, 0, 0, width, height, null);
            } finally {
                g.dispose();
            }
            byte[] data = alpha ? writePng(scaled) : writeJpeg(scaled);
            // A tiny original can be smaller than its re-encoded copy: serve that. One that is not small has been
            // stopped as it was written (SmallCopy).
            if (data.length >= original.length) {
                return null;
            }
            return new Thumbnail(alpha ? "image/png" : "image/jpeg", data);
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    /**
     * Decodes the first frame, skipping pixels while reading so that a huge map is never fully held in memory: the
     * result is at most about twice the wanted size before the final smooth scaling. Null when it cannot be decoded,
     * when it has more than {@link #MAX_SOURCE_PIXELS} ({@link #MAX_HELD_PIXELS} for a JPEG held whole), when it
     * takes more than {@link #MAX_PASSES}, or when even subsampled it would be more than {@link #MAX_DECODED_PIXELS}.
     */
    static BufferedImage read(byte[] data, int size) throws IOException {
        if (JpegParts.passes(data) > MAX_PASSES) {
            return null;
        }
        long maxPixels = JpegParts.isHeldWhole(data) ? MAX_HELD_PIXELS : MAX_SOURCE_PIXELS;
        return ImageReaders.read(data, reader -> {
            int width = reader.getWidth(0);
            int height = reader.getHeight(0);
            if ((long) width * height > maxPixels) {
                return null;
            }
            int shorter = Math.min(width, height);
            int step = Math.max(1, shorter / (size * 2));
            if (decodedPixels(width, height, step) > MAX_DECODED_PIXELS) {
                return null;
            }
            ImageReadParam param = reader.getDefaultReadParam();
            param.setSourceSubsampling(step, step, 0, 0);
            return reader.read(0, param);
        });
    }

    /** The pixels of an image of this size read with every {@code step}th pixel in each direction. */
    static long decodedPixels(int width, int height, int step) {
        return ((long) width + step - 1) / step * (((long) height + step - 1) / step);
    }

    /**
     * Where a copy is written: once it is more than {@link #MAX_COPY_BYTES} it is no small copy, and writing it stops
     * there (the PNG writer hands on its bytes as it encodes; for a JPEG see {@link SmallCopyStream}) rather than going
     * on to a copy that is thrown away.
     */
    static final class SmallCopy extends ByteArrayOutputStream {

        @Override
        public void write(int b) {
            room(1);
            super.write(b);
        }

        @Override
        public void write(byte[] b, int off, int len) {
            room(len);
            super.write(b, off, len);
        }

        private void room(int more) {
            requireSmall((long) count + more);
        }
    }

    /**
     * What the JPEG writer writes to: it keeps all it is given in memory until the end, so it stops the writing itself
     * once the copy is no small one.
     */
    static final class SmallCopyStream extends MemoryCacheImageOutputStream {

        SmallCopyStream(SmallCopy out) {
            super(out);
        }

        @Override
        public void write(int b) throws IOException {
            requireSmall(getStreamPosition() + 1);
            super.write(b);
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            requireSmall(getStreamPosition() + len);
            super.write(b, off, len);
        }
    }

    private static void requireSmall(long bytes) {
        if (bytes > MAX_COPY_BYTES) {
            throw new UncheckedIOException(new IOException("The copy is not small"));
        }
    }

    static byte[] writePng(BufferedImage image) throws IOException {
        SmallCopy out = new SmallCopy();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    static byte[] writeJpeg(BufferedImage image) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        SmallCopy out = new SmallCopy();
        try (ImageOutputStream stream = new SmallCopyStream(out)) {
            writer.setOutput(stream);
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(JPEG_QUALITY);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }
}
