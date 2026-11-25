package se.eris.rrpg.remoterpg.service;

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
 * are needed ({@link #file}). What is read counts towards {@link ArchiveService#MAX_TOTAL_BYTES} unpacked.
 */
final class ArchiveFile implements AutoCloseable {

    private final ZipFile zip;
    private final String what;
    private final String mainName;
    private final byte[] main;
    private final Map<String, ZipEntry> files;
    private long total;

    private ArchiveFile(ZipFile zip, String what, String mainName, byte[] main, Map<String, ZipEntry> files) {
        this.zip = zip;
        this.what = what;
        this.mainName = mainName;
        this.main = main;
        this.files = files;
        this.total = main.length;
    }

    /**
     * What {@code use} makes of the archive. It goes to a file first and its pictures are read one at a time, so an
     * import holds at most one picture in memory, not the whole unpacked archive. {@code what} is what the archive is
     * called in errors, such as "campaign archive"; its main file is {@code mainFile} or {@code mainFile5} (JSON5).
     */
    static <T> T with(InputStream in, String what, String mainFile, String mainFile5, Function<ArchiveFile, T> use) {
        Path file = null;
        try {
            file = Files.createTempFile("rrpg-import-", ".zip");
            Files.copy(in, file, StandardCopyOption.REPLACE_EXISTING);
            try (ArchiveFile archive = open(file, what, mainFile, mainFile5)) {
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

    private static ArchiveFile open(Path file, String what, String mainFile, String mainFile5) {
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
            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                if (entry.isDirectory()) {
                    continue;
                }
                if (files.size() >= ArchiveService.MAX_FILES) {
                    throw Errors.badRequest("The archive has more than " + ArchiveService.MAX_FILES + " files");
                }
                if (mainFile.equals(entry.getName()) || mainFile5.equals(entry.getName())) {
                    if (mainName != null) {
                        throw Errors.badRequest("The archive has both " + mainFile + " and " + mainFile5);
                    }
                    mainName = entry.getName();
                } else {
                    files.put(entry.getName(), entry);
                }
            }
            if (mainName == null) {
                throw Errors.badRequest("The file is not a " + what + ": " + mainFile + " is missing");
            }
            byte[] main;
            try (InputStream in = zip.getInputStream(zip.getEntry(mainName))) {
                main = ArchiveService.readAtMost(in, ArchiveService.MAX_CAMPAIGN_BYTES, mainName);
            }
            return new ArchiveFile(zip, what, mainName, main, files);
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

    /** The file of that name in the archive, unpacked; null when there is none. */
    byte[] file(String name) {
        ZipEntry entry = name == null ? null : files.get(name);
        if (entry == null) {
            return null;
        }
        try (InputStream in = zip.getInputStream(entry)) {
            byte[] data = ArchiveService.readAtMost(in, ArchiveService.MAX_IMAGE_BYTES, name);
            total += data.length;
            if (total > ArchiveService.MAX_TOTAL_BYTES) {
                throw Errors.badRequest("The archive is too large when unpacked");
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

    /** A name in an archive, trimmed: 1 to {@code max} characters. */
    static String text(String value, int max, String what) {
        String trimmed = value == null ? "" : value.strip();
        if (trimmed.isEmpty() || trimmed.length() > max) {
            throw Errors.badRequest(what + " must be 1-" + max + " characters");
        }
        return trimmed;
    }

    /** The list, empty when the archive has none. */
    static <T> List<T> listOf(List<T> list) {
        return list == null ? List.of() : list;
    }
}
