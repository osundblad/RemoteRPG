package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.function.Predicate;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/**
 * Opens uploaded ZIP archives that are read as they stream in, reads their files within limits, and names the ones made
 * for download.
 */
public final class Zips {

    /** The most a campaign archive's main file (campaign.json) may unpack to. */
    static final long MAX_CAMPAIGN_BYTES = 50L * 1024 * 1024;
    /** The most one picture in an archive may unpack to. */
    static final long MAX_IMAGE_BYTES = 100L * 1024 * 1024;
    /** Unpacked size of all entries together, so a small archive cannot unpack to fill the memory. */
    static final long MAX_TOTAL_BYTES = 500L * 1024 * 1024;
    /**
     * What the files of an archive that are not used may unpack to together: they are unpacked too, to find the next
     * one, though nothing of them is kept.
     */
    static final long MAX_PASSED_OVER_BYTES = MAX_TOTAL_BYTES;
    /** The most files an imported archive may hold. */
    static final int MAX_FILES = 2_000;

    /** The first bytes of a ZIP archive: a file's local header, or the end of an archive with no files. */
    private static final byte[][] SIGNATURES = {{'P', 'K', 3, 4}, {'P', 'K', 5, 6}};

    private Zips() {
    }

    /**
     * How much of an archive {@link #forEachFile} reads: how many files, how large each may unpack to, and how large
     * all of them together.
     */
    record Limits(int files, long fileBytes, long totalBytes) {

        /** The limits of the archives of pictures, objects and maps imported into a campaign. */
        static final Limits ARCHIVE = new Limits(MAX_FILES, MAX_IMAGE_BYTES, MAX_TOTAL_BYTES);
    }

    /** Counts what is unpacked of files that are not used, of one archive or of all of an upload. */
    static final class PassedOver {

        /** The most bytes passed over before they are counted. */
        private static final int PIECE = 64 * 1024;

        /** How many bytes more may be; negative once there were too many. */
        private long left;

        PassedOver(long most) {
            this.left = most;
        }

        /** Counts so many bytes; false when they are too many. */
        private boolean add(long bytes) {
            left -= bytes;
            return left >= 0;
        }

        /**
         * Passes over what is left of the file the archive is at, which unpacks it, no further than one byte past what
         * may be; false when it is too much.
         */
        private boolean restOf(ZipInputStream zip) throws IOException {
            while (left >= 0) {
                // A piece at a time, so that what a damaged file unpacks to before it fails is counted too
                long now = zip.skip(Math.min(left + 1, PIECE));
                if (now <= 0) {
                    return true;
                }
                left -= now;
            }
            return false;
        }
    }

    /**
     * What {@link #forEachFile} does with each file of an archive, and when a limit is reached. Reaching one refuses
     * the archive, unless the method for it is overridden to return, which stops reading (too many files, too large
     * unpacked) or passes over the file (one file too large).
     */
    @FunctionalInterface
    interface FileUse {

        /** Uses a file of the archive: its path, with forward slashes, and what it unpacks to. */
        void use(String path, byte[] data) throws IOException;

        /** The archive holds more than {@code max} files. */
        default void tooManyFiles(int max) {
            throw Zips.tooManyFiles(max);
        }

        /** The file at {@code path} unpacks to more than one file may. */
        default void tooLarge(String path) {
            throw tooLargeInArchive(path);
        }

        /** The files read unpack to more than all of them together may. */
        default void tooLargeUnpacked() {
            throw Zips.tooLargeUnpacked();
        }
    }

    /** The refusal of an archive with more than {@code max} files. */
    static RuntimeException tooManyFiles(int max) {
        return Errors.badRequest("The archive has more than " + max + " files");
    }

    /** The refusal of an archive whose files unpack to more than all of them together may. */
    static RuntimeException tooLargeUnpacked() {
        return Errors.badRequest("The archive is too large when unpacked");
    }

    /**
     * Reads the files of the archive one after the other and hands each that {@code wanted} accepts (by its path, with
     * forward slashes) to {@code use}, within the {@code limits}: only the files wanted count towards them; folders
     * are passed over. What is passed over may unpack to {@link #MAX_PASSED_OVER_BYTES} together; past that, reading
     * ends as when the files wanted are too large. Returns how many files were used.
     */
    static int forEachFile(ZipInputStream zip, Limits limits, Predicate<String> wanted, FileUse use)
            throws IOException {
        return forEachFile(zip, limits, new PassedOver(MAX_PASSED_OVER_BYTES), wanted, use);
    }

    /** As the other, for one of several archives uploaded together, whose files passed over count together. */
    static int forEachFile(ZipInputStream zip, Limits limits, PassedOver passedOver, Predicate<String> wanted,
                           FileUse use) throws IOException {
        int files = 0;
        int used = 0;
        long total = 0;
        ZipEntry entry;
        while ((entry = zip.getNextEntry()) != null) {
            String path = entry.getName().replace('\\', '/');
            if (entry.isDirectory() || !wanted.test(path)) {
                if (!passedOver.restOf(zip)) {
                    use.tooLargeUnpacked();
                    return used;
                }
                continue;
            }
            if (++files > limits.files()) {
                use.tooManyFiles(limits.files());
                return used;
            }
            byte[] data = zip.readNBytes(Math.toIntExact(limits.fileBytes() + 1));
            if (data.length > limits.fileBytes()) {
                use.tooLarge(path);
                if (!passedOver.add(data.length) || !passedOver.restOf(zip)) {
                    use.tooLargeUnpacked();
                    return used;
                }
                continue;
            }
            total += data.length;
            if (total > limits.totalBytes()) {
                use.tooLargeUnpacked();
                return used;
            }
            use.use(path, data);
            used++;
        }
        return used;
    }

    /**
     * What {@code in} holds, refused as "{@code name} in the archive is too large" when that is over {@code max}
     * bytes.
     */
    static byte[] readAtMost(InputStream in, long max, String name) throws IOException {
        byte[] data = in.readNBytes(Math.toIntExact(max + 1));
        if (data.length > max) {
            throw tooLargeInArchive(name);
        }
        return data;
    }

    private static RuntimeException tooLargeInArchive(String name) {
        return Errors.badRequest(name + " in the archive is too large");
    }

    /**
     * A file name for something called {@code name}: what is not a letter, digit, space, - or _ becomes _, and
     * {@code fallback} stands in for a name with nothing left; then the {@code suffix} (".rrpg.zip", say).
     */
    public static String fileName(String name, String fallback, String suffix) {
        String safe = name.replaceAll("[^\\p{L}\\p{N} _-]+", "_").strip();
        return (safe.isEmpty() ? fallback : safe) + suffix;
    }

    /**
     * An entry for {@code data} stored as it is, for what is compressed already, such as pictures. Its size and
     * checksum are set here, since a stored entry's must be known before its data is written.
     */
    static ZipEntry storedEntry(String name, byte[] data) {
        ZipEntry entry = new ZipEntry(name);
        CRC32 crc = new CRC32();
        crc.update(data);
        entry.setMethod(ZipEntry.STORED);
        entry.setSize(data.length);
        entry.setCompressedSize(data.length);
        entry.setCrc(crc.getValue());
        return entry;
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
    static @NonNull ZipInputStream open(InputStream in) throws IOException {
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
