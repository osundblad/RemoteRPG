package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.MemoryCacheImageInputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Iterator;

/** Reads pictures held in memory with the image reader that knows their format. */
final class ImageReaders {

    private ImageReaders() {
    }

    /** What is read of a picture with a reader set to it. */
    @FunctionalInterface
    interface Read<T> {
        T read(ImageReader reader) throws IOException;
    }

    /**
     * What {@code read} reads of the picture with the first reader that knows its format, set to it to read forwards
     * only and without its metadata, and disposed of afterwards; null when no reader knows the format.
     */
    static <T> @Nullable T read(byte[] data, Read<T> read) throws IOException {
        // In memory: the default stream copies the picture to a temporary file first
        try (ImageInputStream in = new MemoryCacheImageInputStream(new ByteArrayInputStream(data))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) {
                return null;
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(in, true, true);
                return read.read(reader);
            } finally {
                reader.dispose();
            }
        }
    }
}
