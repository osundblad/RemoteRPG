package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipFile;

/**
 * A ZIP archive being imported: its main file (JSON, or JSON5), read, and its other files, read one at a time when they
 * are needed ({@link #file}), within the limits {@link Zips#forEachFile} keeps to: how many files it may hold (folders
 * not counted), how large each of the other files may unpack to, and how large all that is read together. The main
 * file may unpack to {@link Zips#MAX_CAMPAIGN_BYTES} and counts towards the total.
 */
final class ArchiveFile implements AutoCloseable {

    private final ZipFile zip;
    private final Zips.Limits limits;
    private final String what;
    private final String mainName;
    private final byte[] main;
    private final Map<String, ZipEntry> files;
    private long total;

    private ArchiveFile(ZipFile zip, Zips.Limits limits, String what, String mainName, byte[] main,
                        Map<String, ZipEntry> files) {
        this.zip = zip;
        this.limits = limits;
        this.what = what;
        this.mainName = mainName;
        this.main = main;
        this.files = files;
        this.total = main.length;
        if (total > limits.totalBytes()) {
            throw Zips.tooLargeUnpacked();
        }
    }

    /** As {@link #with(InputStream, Zips.Limits, String, String, String, Function)}, within the limits of archives. */
    static <T> T with(InputStream in, String what, String mainFile, String mainFile5, Function<ArchiveFile, T> use) {
        return with(in, Zips.Limits.ARCHIVE, what, mainFile, mainFile5, use);
    }

    /**
     * What {@code use} makes of the archive, read within the {@code limits}. It goes to a file first and its pictures
     * are read one at a time, so an import holds at most one picture in memory, not the whole unpacked archive.
     * {@code what} is what the archive is called in errors, such as "campaign archive"; its main file is
     * {@code mainFile} or {@code mainFile5} (JSON5).
     */
    static <T> T with(InputStream in, Zips.Limits limits, String what, String mainFile, String mainFile5,
                      Function<ArchiveFile, T> use) {
        Path file = null;
        try {
            file = Files.createTempFile("rrpg-import-", ".zip");
            Files.copy(in, file, StandardCopyOption.REPLACE_EXISTING);
            try (ArchiveFile archive = open(file, limits, what, mainFile, mainFile5)) {
                return use.apply(archive);
            }
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        } finally {
            if (file != null) {
                try {
                    Files.deleteIfExists(file);
                } catch (IOException ignored) {
                    // a temporary file; the system clears those
                }
            }
        }
    }

    /**
     * Whether {@code in} is a ZIP archive with {@code mainFile} or {@code mainFile5} at its top, judged from its list of
     * files alone (nothing is unpacked); false for anything else, also a file that cannot be read.
     */
    static boolean holds(InputStream in, String mainFile, String mainFile5) {
        Path file = null;
        try {
            file = Files.createTempFile("rrpg-kind-", ".zip");
            Files.copy(in, file, StandardCopyOption.REPLACE_EXISTING);
            try (ZipFile zip = new ZipFile(file.toFile(), StandardCharsets.UTF_8)) {
                return zip.getEntry(mainFile) != null || zip.getEntry(mainFile5) != null;
            }
        } catch (IOException | IllegalArgumentException e) {
            return false;
        } finally {
            if (file != null) {
                try {
                    Files.deleteIfExists(file);
                } catch (IOException ignored) {
                    // a temporary file; the system clears those
                }
            }
        }
    }

    private static @NonNull ArchiveFile open(Path file, Zips.Limits limits, String what, String mainFile,
                                             String mainFile5) {
        ZipFile zip;
        try {
            zip = new ZipFile(file.toFile(), StandardCharsets.UTF_8);
        } catch (ZipException e) {
            throw Errors.badRequest("The file is not a valid " + what);
        } catch (IllegalArgumentException e) {
            // Some JDKs throw this rather than a ZipException for an entry name that is not valid UTF-8.
            throw Errors.badRequest("The archive has a file whose name cannot be read");
        } catch (IOException e) {
            throw Errors.badRequest("Could not read the archive");
        }
        try {
            String mainName = null;
            Map<String, ZipEntry> files = new HashMap<>();
            int count = 0;
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                if (entry.isDirectory()) {
                    continue;
                }
                if (++count > limits.files()) {
                    throw Zips.tooManyFiles(limits.files());
                }
                if (mainFile.equals(entry.getName()) || mainFile5.equals(entry.getName())) {
                    if (mainName != null) {
                        throw Errors.badRequest("The archive has both " + mainFile + " and " + mainFile5);
                    }
                    mainName = entry.getName();
                } else {
                    files.put(entry.getName().replace('\\', '/'), entry);
                }
            }
            if (mainName == null) {
                throw Errors.badRequest("The file is not a " + what + ": " + mainFile + " is missing");
            }
            byte[] main;
            try (InputStream in = zip.getInputStream(zip.getEntry(mainName))) {
                main = Zips.readAtMost(in, Zips.MAX_CAMPAIGN_BYTES, mainName);
            }
            return new ArchiveFile(zip, limits, what, mainName, main, files);
        } catch (IOException | IllegalArgumentException e) {
            closeQuietly(zip);
            throw Errors.badRequest(e instanceof IllegalArgumentException
                    ? "The archive has a file whose name cannot be read"
                    : "The file is not a valid " + what);
        } catch (RuntimeException e) {
            closeQuietly(zip);
            throw e;
        }
    }

    private static void closeQuietly(ZipFile zip) {
        try {
            zip.close();
        } catch (IOException ignored) {
            // nothing more to do with it
        }
    }

    /** The name of the main file, as the archive has it. */
    String mainName() {
        return mainName;
    }

    byte[] main() {
        return main;
    }

    /** The file of that name (its path, with forward slashes) in the archive, unpacked; null when there is none. */
    byte @Nullable [] file(@Nullable String name) {
        ZipEntry entry = name == null ? null : files.get(name);
        if (entry == null) {
            return null;
        }
        try (InputStream in = zip.getInputStream(entry)) {
            byte[] data = Zips.readAtMost(in, limits.fileBytes(), name);
            total += data.length;
            if (total > limits.totalBytes()) {
                throw Zips.tooLargeUnpacked();
            }
            return data;
        } catch (ZipException e) {
            throw Errors.badRequest("The file is not a valid " + what);
        } catch (IOException e) {
            throw Errors.badRequest("Could not read " + name + " in the archive");
        }
    }

    @Override
    public void close() throws IOException {
        zip.close();
    }

    /** The list, empty when the archive has none. */
    static <T> List<T> listOf(@Nullable List<T> list) {
        return list == null ? List.of() : list;
    }
}
