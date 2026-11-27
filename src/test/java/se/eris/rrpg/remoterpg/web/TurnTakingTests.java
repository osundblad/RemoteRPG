package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.assertj.core.api.Assertions.assertThat;

/** Reading takes no turn of its campaign; a change takes it once its body is read, an upload once it has arrived. */
class TurnTakingTests {

    @ParameterizedTest
    @CsvSource({"GET, application/json, NONE", "HEAD, , NONE", "OPTIONS, , NONE",
            "GET, multipart/form-data; boundary=x, NONE",
            "PUT, application/json, ONCE_THE_BODY_IS_READ", "POST, , ONCE_THE_BODY_IS_READ",
            "DELETE, , ONCE_THE_BODY_IS_READ", "PATCH, application/x-www-form-urlencoded, ONCE_THE_BODY_IS_READ",
            "POST, multipart/form-data; boundary=x, ONCE_UPLOADED", "PUT, Multipart/Form-Data, ONCE_UPLOADED"})
    void theTurnIsTakenAsTheRequestSays(String method, String contentType, TurnTaking taking) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, "/api/sessions/x/name");
        request.setContentType(contentType);

        assertThat(TurnTaking.of(request)).isEqualTo(taking);
    }
}
