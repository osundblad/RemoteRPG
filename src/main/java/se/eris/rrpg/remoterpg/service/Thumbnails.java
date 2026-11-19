package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.StoredImage;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Small copies of stored images for lists (image search, token list, administration), so a search that matches twenty
 * map backgrounds does not download twenty full-size maps. Stored images never change, so the copies are cached.
 * WebP, which the JDK cannot decode, anything that fails to decode, and images that would take more than
 * {@link #MAX_DECODED_PIXELS} to decode are served as the original, which is never cached: the cache only ever holds
 * small copies, however large the uploads are.
 */
@Component
public class Thumbnails {

    /** The sizes handed out; a request is rounded up to one of them, which keeps the cache small. */
    static final int[] SIZES = {64, 128, 256, 512};
    private static final int MAX_CACHED = 1000;
    private static final float JPEG_QUALITY = 0.85f;
    /**
     * The most pixels decoded for a thumbnail (about 64 MB as ARGB). Subsampling keeps a large map well below it; only
     * an image with an extreme shape, such as one pixel wide and a hundred million high, cannot be brought under it.
     */
    static final long MAX_DECODED_PIXELS = 16_000_000;

    public record Thumbnail(String contentType, byte[] data) {
    }

    private record Key(UUID imageId, int size) {
    }

    private final Map<Key, Thumbnail> cache = new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Key, Thumbnail> eldest) {
            return size() > MAX_CACHED;
        }
    };

    /** The image scaled down so its shorter side is about {@code size} pixels; never scaled up. */
    public Thumbnail of(StoredImage image, int size) {
        return of(image.getId(), image.getContentType(), image.getData(), size);
    }

    /**
     * A picture known by {@code id} (a campaign's image or a library image; their ids never collide) scaled down so
     * its shorter side is about {@code size} pixels; never scaled up.
     */
    public Thumbnail of(UUID id, String contentType, byte[] data, int size) {
        Key key = new Key(id, snap(size));
        synchronized (cache) {
            Thumbnail cached = cache.get(key);
            if (cached != null) {
                return cached;
            }
        }
        Thumbnail made = make(data, key.size());
        if (made == null) {
            return new Thumbnail(contentType, data);
        }
        synchronized (cache) {
            cache.put(key, made);
        }
        return made;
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
    private static Thumbnail make(byte[] original, int size) {
        try {
            BufferedImage source = read(original, size);
            if (source == null) {
                return null;
            }
            int shorter = Math.min(source.getWidth(), source.getHeight());
            double scale = Math.min(1.0, (double) size / shorter);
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
            // A tiny original can be smaller than its re-encoded copy.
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
     * or when even subsampled it would be more than {@link #MAX_DECODED_PIXELS}.
     */
    static BufferedImage read(byte[] data, int size) throws IOException {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(data))) {
            if (in == null) {
                return null;
            }
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                return null;
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                int shorter = Math.min(width, height);
                int step = Math.max(1, shorter / (size * 2));
                if (decodedPixels(width, height, step) > MAX_DECODED_PIXELS) {
                    return null;
                }
                ImageReadParam param = reader.getDefaultReadParam();
                param.setSourceSubsampling(step, step, 0, 0);
                return reader.read(0, param);
            } finally {
                reader.dispose();
            }
        }
    }

    /** The pixels of an image of this size read with every {@code step}th pixel in each direction. */
    static long decodedPixels(int width, int height, int step) {
        return ((long) width + step - 1) / step * (((long) height + step - 1) / step);
    }

    private static byte[] writePng(BufferedImage image) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, "png", out);
        return out.toByteArray();
    }

    private static byte[] writeJpeg(BufferedImage image) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ImageOutputStream stream = ImageIO.createImageOutputStream(out)) {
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
