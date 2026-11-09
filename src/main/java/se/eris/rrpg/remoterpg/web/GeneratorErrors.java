package se.eris.rrpg.remoterpg.web;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;

/** Sends the reason a table could not be saved or rolled, so the editor can show which row is wrong. */
@RestControllerAdvice(assignableTypes = GeneratorController.class)
class GeneratorErrors {

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<ErrorMessage> rejected(ResponseStatusException e) {
        return ResponseEntity.status(e.getStatusCode())
                .body(new ErrorMessage(e.getStatusCode().value(), e.getReason()));
    }
}
