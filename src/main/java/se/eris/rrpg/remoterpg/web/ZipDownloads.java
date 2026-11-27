package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/** The ZIP archives the browser downloads as a file (a campaign, a map, a table project). */
public final class ZipDownloads {

    private ZipDownloads() {
    }

    /** What writes an archive: a service's export, in a transaction of its own that ends when it returns. */
    @FunctionalInterface
    public interface Archive {
        void writeTo(OutputStream out) throws IOException;
    }

    /**
     * Sends the archive as a file saved as {@code fileName} (see {@link #attach}). It is written into a temporary file
     * first, and sent from there once it is whole: the transaction that writes it, and the database connection it
     * holds, end before the first byte goes out, so a client that reads slowly (or not at all) holds neither. The file
     * is deleted once sent, or when writing or sending fails. Nothing is sent when writing fails, so a refusal (a
     * {@code ResponseStatusException}) is answered as any other.
     */
    public static void send(HttpServletResponse response, String fileName, Archive archive) throws IOException {
        Path file = Files.createTempFile("rrpg-download-", ".zip");
        try {
            try (OutputStream out = new BufferedOutputStream(Files.newOutputStream(file))) {
                archive.writeTo(out);
            }
            attach(response, fileName);
            response.setContentLengthLong(Files.size(file));
            Files.copy(file, response.getOutputStream());
        } finally {
            Files.deleteIfExists(file);
        }
    }

    /**
     * Makes the response a ZIP archive saved as {@code fileName}, which may have any characters: it is sent in UTF-8
     * too, for the browsers that read that.
     */
    public static void attach(HttpServletResponse response, String fileName) {
        response.setContentType("application/zip");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                .filename(fileName, StandardCharsets.UTF_8)
                .build()
                .toString());
    }
}
