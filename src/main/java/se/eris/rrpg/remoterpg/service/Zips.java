package se.eris.rrpg.remoterpg.service;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/** Opens uploaded ZIP archives that are read as they stream in, and names the ones made for download. */
public final class Zips {

    /** The first bytes of a ZIP archive: a file's local header, or the end of an archive with no files. */
    private static final byte[][] SIGNATURES = {{'P', 'K', 3, 4}, {'P', 'K', 5, 6}};

    private Zips() {
    }

    /**
     * A file name for something called {@code name}: what is not a letter, digit, space, - or _ becomes _, and
     * {@code fallback} stands in for a name with nothing left; then the {@code suffix} (".rrpg.zip", say).
     */
    public static String fileName(String name, String fallback, String suffix) {
        String safe = name.replaceAll("[^\\p{L}\\p{N} _-]+", "_").strip();
        return (safe.isEmpty() ? fallback : safe) + suffix;
    }

    /** Whether {@code data} starts as a ZIP archive does. */
    static boolean isZip(byte[] data) {
        byte[] head = Arrays.copyOf(data, 4);
        return Arrays.stream(SIGNATURES).anyMatch(signature -> Arrays.equals(head, signature));
    }

    /**
     * The archive {@code in} holds, read from its first byte; a {@link ZipException} when it does not start as a ZIP
     * archive does. {@link ZipInputStream} itself reads anything else, such as a picture, as an archive without files,
     * so an upload that is no archive at all would be taken for an empty one.
     */
    static ZipInputStream open(InputStream in) throws IOException {
        BufferedInputStream buffered = new BufferedInputStream(in);
        buffered.mark(4);
        byte[] head = buffered.readNBytes(4);
        buffered.reset();
        for (byte[] signature : SIGNATURES) {
            if (Arrays.equals(head, signature)) {
                return new ZipInputStream(buffered);
            }
        }
        throw new ZipException("Not a ZIP archive");
    }
}
