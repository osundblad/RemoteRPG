package se.eris.rrpg.remoterpg.web;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.unit.DataSize;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.ApiErrorDto;
import se.eris.rrpg.remoterpg.service.Limit;
import se.eris.rrpg.remoterpg.service.LimitReachedException;
import se.eris.rrpg.remoterpg.service.Limits;
import se.eris.rrpg.remoterpg.service.RollVariablesException;

/**
 * Sends why a request to any of the API's controllers was refused, so the page can tell it: which row of a table is
 * wrong, why a texture cannot be deleted, and so on; and for a roll, that its Variables field is at fault. Only a
 * refusal made on purpose ({@link ResponseStatusException}, whose reason is written for the user) is answered so, and
 * a body past the size limit ({@link RequestBodyLimit}), and an upload that is no multipart body; any other failure
 * still gets Spring's answer, which says nothing of its cause. The answer is JSON whatever the request accepts: left to
 * choose, Spring would find nothing to send to one that takes only pictures, say, and log that with a stack trace.
 */
@RestControllerAdvice(basePackageClasses = ApiErrors.class)
class ApiErrors {

    private final Limits limits;

    ApiErrors(Limits limits) {
        this.limits = limits;
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<ApiErrorDto> rejected(ResponseStatusException e) {
        String field = e instanceof RollVariablesException ? RollVariablesException.FIELD : null;
        return ResponseEntity.status(e.getStatusCode())
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ApiErrorDto(e.getStatusCode().value(), e.getReason(), field,
                        LimitReachedException.in(e) ? true : null));
    }

    /**
     * A body that did not say how large it was and went past the limit while it was read for the handler (Spring
     * wraps the failure as a body it could not read, which would be a 400): 413 Content Too Large, as a body that
     * says it is too large gets at once.
     */
    @ExceptionHandler(RequestBodyLimit.TooLarge.class)
    ResponseEntity<ApiErrorDto> tooLarge(RequestBodyLimit.TooLarge e) {
        return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ApiErrorDto(HttpStatus.CONTENT_TOO_LARGE.value(), e.getMessage(), null, null));
    }

    /** There was no room for more of the body ({@link ArrivingBodies}): 503, and it may be tried again in a moment. */
    @ExceptionHandler(ArrivingBodies.Busy.class)
    ResponseEntity<ApiErrorDto> busy(ArrivingBodies.Busy e) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .header(HttpHeaders.RETRY_AFTER, "5")
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ApiErrorDto(HttpStatus.SERVICE_UNAVAILABLE.value(), e.getMessage(), null, null));
    }

    /** The body came more slowly than it must ({@link ArrivingBodies}): 408, and the connection ends. */
    @ExceptionHandler(ArrivingBodies.TooSlow.class)
    ResponseEntity<ApiErrorDto> tooSlow(ArrivingBodies.TooSlow e) {
        return ResponseEntity.status(HttpStatus.REQUEST_TIMEOUT)
                .header(HttpHeaders.CONNECTION, "close")
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ApiErrorDto(HttpStatus.REQUEST_TIMEOUT.value(), e.getMessage(), null, null));
    }

    /**
     * An upload whose body cannot be read as parts, such as one whose type was folded onto a second line, which the
     * servlet container reads with a leading blank that Spring does not take for a multipart type: 400 Bad Request,
     * not a server error with its stack trace in the log. One past the upload limit stays 413 Content Too Large, and
     * one that failed on the server's side (see {@link ServerFault}) stays a server error, handed back to Spring.
     */
    @ExceptionHandler(MultipartException.class)
    ResponseEntity<ApiErrorDto> notParts(MultipartException e) {
        if (ServerFault.in(e)) {
            throw e;
        }
        HttpStatus status = e instanceof MaxUploadSizeExceededException ? HttpStatus.CONTENT_TOO_LARGE
                : HttpStatus.BAD_REQUEST;
        String message = e instanceof MaxUploadSizeExceededException tooLarge
                ? "A file can be at most " + megabytes(tooLarge) + " MB" : "The upload could not be read";
        return ResponseEntity.status(status)
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ApiErrorDto(status.value(), message, null,
                        status == HttpStatus.CONTENT_TOO_LARGE ? true : null));
    }

    /** The most a file may hold: what the check says it went past, or as configured when the container refused it. */
    private long megabytes(MaxUploadSizeExceededException e) {
        long most = e.getMaxUploadSize() > 0 ? e.getMaxUploadSize() : limits.all().get(Limit.UPLOAD_BYTES).max();
        return DataSize.ofBytes(most).toMegabytes();
    }
}
