package se.eris.rrpg.remoterpg.web;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.ApiErrorDto;
import se.eris.rrpg.remoterpg.service.RollVariablesException;

/**
 * Sends why a request to any of the API's controllers was refused, so the page can tell it: which row of a table is
 * wrong, why a texture cannot be deleted, and so on; and for a roll, that its Variables field is at fault. Only a
 * refusal made on purpose ({@link ResponseStatusException}, whose reason is written for the user) is answered so, and
 * a body past the size limit ({@link RequestBodyLimit}); any other failure still gets Spring's answer, which says
 * nothing of its cause.
 */
@RestControllerAdvice(basePackageClasses = ApiErrors.class)
class ApiErrors {

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<ApiErrorDto> rejected(ResponseStatusException e) {
        String field = e instanceof RollVariablesException ? RollVariablesException.FIELD : null;
        return ResponseEntity.status(e.getStatusCode())
                .body(new ApiErrorDto(e.getStatusCode().value(), e.getReason(), field));
    }

    /**
     * A body that did not say how large it was and went past the limit while it was read for the handler (Spring
     * wraps the failure as a body it could not read, which would be a 400): 413 Content Too Large, as a body that
     * says it is too large gets at once.
     */
    @ExceptionHandler(RequestBodyLimit.TooLarge.class)
    ResponseEntity<ApiErrorDto> tooLarge(RequestBodyLimit.TooLarge e) {
        return ResponseEntity.status(HttpStatus.CONTENT_TOO_LARGE)
                .body(new ApiErrorDto(HttpStatus.CONTENT_TOO_LARGE.value(), e.getMessage(), null));
    }
}
