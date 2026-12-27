package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.ApiErrorDto;
import se.eris.rrpg.remoterpg.service.LimitReachedException;
import se.eris.rrpg.remoterpg.service.RollVariablesException;
import se.eris.rrpg.remoterpg.service.TestLimits;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** What the API's requests answer when refused on purpose. */
class ApiErrorsTests {

    private final ApiErrors errors = new ApiErrors(TestLimits.asBuilt());

    private static String json(ApiErrorDto error) {
        return JsonMapper.builder().build().writeValueAsString(error);
    }

    @Test
    void saysWhyWithoutAFieldWhenNoneIsAtFault() {
        ResponseEntity<ApiErrorDto> answer =
                errors.rejected(new ResponseStatusException(HttpStatus.NOT_FOUND, "No table called x"));

        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(json(answer.getBody())).isEqualTo("{\"status\":404,\"message\":\"No table called x\"}");
    }

    @Test
    void saysWhenALimitRefusedIt() {
        LimitReachedException refused = mock();
        when(refused.getStatusCode()).thenReturn(HttpStatus.BAD_REQUEST);
        when(refused.getReason()).thenReturn("Too long");

        assertThat(json(errors.rejected(refused).getBody()))
                .isEqualTo("{\"status\":400,\"message\":\"Too long\",\"limit\":true}");
    }

    @Test
    void namesTheVariablesWhenTheyAreAtFault() {
        RollVariablesException refused = mock();
        when(refused.getStatusCode()).thenReturn(HttpStatus.BAD_REQUEST);
        when(refused.getReason()).thenReturn("31 is not name=expression");

        ResponseEntity<ApiErrorDto> answer = errors.rejected(refused);

        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(json(answer.getBody())).isEqualTo(
                "{\"status\":400,\"message\":\"31 is not name=expression\",\"field\":\"variables\"}");
    }

    @Test
    void aBodyPastTheLimitIsTooLarge() {
        ResponseEntity<ApiErrorDto> answer = errors.tooLarge(new RequestBodyLimit.TooLarge(1024));

        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.CONTENT_TOO_LARGE);
        assertThat(json(answer.getBody()))
                .isEqualTo("{\"status\":413,\"message\":\"The request is larger than 1024 bytes\"}");
    }

    /** The size in force when the app refused it, and the configured one when the servlet container did. */
    @ParameterizedTest
    @CsvSource({"5242880, 5", "-1, 100"})
    void aFileTooLargeIsToldHowLargeItMayBe(long most, long megabytes) {
        ResponseEntity<ApiErrorDto> answer = errors.notParts(new MaxUploadSizeExceededException(most));

        assertThat(answer.getStatusCode()).isEqualTo(HttpStatus.CONTENT_TOO_LARGE);
        assertThat(json(answer.getBody()))
                .isEqualTo("{\"status\":413,\"message\":\"A file can be at most " + megabytes + " MB\",\"limit\":true}");
    }
}
