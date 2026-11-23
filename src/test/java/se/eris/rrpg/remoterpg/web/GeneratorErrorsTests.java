package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.GeneratorErrorDto;
import se.eris.rrpg.remoterpg.service.RollVariablesException;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** What the table projects' requests answer when refused. */
class GeneratorErrorsTests {

    private final GeneratorErrors errors = new GeneratorErrors();

    private static String json(GeneratorErrorDto error) {
        return JsonMapper.builder().build().writeValueAsString(error);
    }

    @Test
    void saysWhyWithoutAFieldWhenNoneIsAtFault() {
        ResponseEntity<GeneratorErrorDto> answer =
                errors.rejected(new ResponseStatusException(HttpStatus.NOT_FOUND, "No table called x"));

        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(json(answer.getBody())).isEqualTo("{\"status\":404,\"message\":\"No table called x\"}");
    }

    @Test
    void namesTheVariablesWhenTheyAreAtFault() {
        RollVariablesException refused = mock();
        when(refused.getStatusCode()).thenReturn(HttpStatus.BAD_REQUEST);
        when(refused.getReason()).thenReturn("31 is not name=expression");

        ResponseEntity<GeneratorErrorDto> answer = errors.rejected(refused);

        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(json(answer.getBody())).isEqualTo(
                "{\"status\":400,\"message\":\"31 is not name=expression\",\"field\":\"variables\"}");
    }
}
