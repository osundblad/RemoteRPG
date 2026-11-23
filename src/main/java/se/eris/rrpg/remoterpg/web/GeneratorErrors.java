package se.eris.rrpg.remoterpg.web;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.GeneratorErrorDto;
import se.eris.rrpg.remoterpg.service.RollVariablesException;

/**
 * Sends the reason a table could not be saved or rolled, so the editor can show which row is wrong, and the roll's
 * Variables field what is wrong with it.
 */
@RestControllerAdvice(assignableTypes = GeneratorController.class)
class GeneratorErrors {

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<GeneratorErrorDto> rejected(ResponseStatusException e) {
        String field = e instanceof RollVariablesException ? RollVariablesException.FIELD : null;
        return ResponseEntity.status(e.getStatusCode())
                .body(new GeneratorErrorDto(e.getStatusCode().value(), e.getReason(), field));
    }
}
