package se.eris.rrpg.remoterpg.web;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.ApiErrorDto;
import se.eris.rrpg.remoterpg.service.RollVariablesException;

/**
 * Sends why a request to any of the API's controllers was refused, so the page can tell it: which row of a table is
 * wrong, why a texture cannot be deleted, and so on; and for a roll, that its Variables field is at fault. Only a
 * refusal made on purpose ({@link ResponseStatusException}, whose reason is written for the user) is answered so; any
 * other failure still gets Spring's answer, which says nothing of its cause.
 */
@RestControllerAdvice(basePackageClasses = ApiErrors.class)
class ApiErrors {

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<ApiErrorDto> rejected(ResponseStatusException e) {
        String field = e instanceof RollVariablesException ? RollVariablesException.FIELD : null;
        return ResponseEntity.status(e.getStatusCode())
                .body(new ApiErrorDto(e.getStatusCode().value(), e.getReason(), field));
    }
}
