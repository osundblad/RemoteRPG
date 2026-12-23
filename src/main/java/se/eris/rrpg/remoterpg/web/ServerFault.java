package se.eris.rrpg.remoterpg.web;

import org.apache.coyote.BadRequestException;
import org.apache.tomcat.util.http.fileupload.FileUploadException;
import org.apache.tomcat.util.http.fileupload.MultipartStream;
import org.apache.tomcat.util.http.fileupload.impl.InvalidContentTypeException;

import java.io.CharConversionException;
import java.io.EOFException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.CharacterCodingException;

/**
 * Tells a request that could not be read because of what was sent from one the server failed to read: the servlet
 * container and Spring report both alike, an upload with no boundary between its parts and one there is no room for on
 * the disk. The first is refused, the second is a server error, and logged as one.
 */
public final class ServerFault {

    private ServerFault() {
    }

    /** Whether the server failed: something could not be read or written, and nothing that was sent explains it. */
    public static boolean in(Throwable failure) {
        boolean failed = false;
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (sent(cause)) {
                return false;
            }
            failed |= cause instanceof IOException || cause instanceof UncheckedIOException || cause instanceof Error;
        }
        return failed;
    }

    /** Whether what was sent explains it: malformed, cut off (a connection closed or too slow too), or too much. */
    private static boolean sent(Throwable cause) {
        return switch (cause) {
            case BadRequestException _, EOFException _, CharConversionException _, CharacterCodingException _,
                 MultipartStream.MalformedStreamException _, MultipartStream.IllegalBoundaryException _,
                 InvalidContentTypeException _ -> true;
            // Tomcat's own findings (no boundary, too many parts); a failure to write a part to disk has a cause
            case FileUploadException upload -> upload.getCause() == null;
            default -> false;
        };
    }
}
