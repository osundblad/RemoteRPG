package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;

import java.nio.charset.StandardCharsets;

/**
 * The ZIP archives the browser downloads as a file: a campaign, a map, a table project ({@link ExportDownloads}), and
 * several library pictures (LibraryController).
 */
public final class ZipDownloads {

    private ZipDownloads() {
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
