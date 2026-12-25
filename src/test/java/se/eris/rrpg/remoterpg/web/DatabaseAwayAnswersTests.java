package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.transaction.CannotCreateTransactionException;
import se.eris.rrpg.remoterpg.store.DatabaseAway;

import java.io.IOException;
import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A request that gets no connection to the database is answered in words for the user; any other failure goes on. */
@ExtendWith(OutputCaptureExtension.class)
class DatabaseAwayAnswersTests {

    private static final RuntimeException AWAY = new CannotCreateTransactionException("no connection",
            new SQLTransientConnectionException("The database is away"));

    private final DatabaseAwayAnswers filter = new DatabaseAwayAnswers();
    private final MockHttpServletResponse response = new MockHttpServletResponse();

    private void request(String method, String path, FilterChain chain) throws ServletException, IOException {
        filter.doFilter(new MockHttpServletRequest(method, path), response, chain);
    }

    @ParameterizedTest
    @CsvSource({"GET, false", "HEAD, false", "POST, true", "PUT, true", "DELETE, true"})
    void itIsToldWhatTheServerCannotDo(String method, boolean saves) throws Exception {
        request(method, "/api/sessions", (_, answer) -> {
            answer.getWriter().write("half an answer");
            throw new ServletException(AWAY);
        });

        assertThat(response.getStatus()).isEqualTo(503);
        assertThat(response.getContentType()).startsWith("application/json");
        assertThat(response.getHeader("Retry-After")).isEqualTo("10");
        assertThat(response.getContentAsString()).isEqualTo("{\"status\":503,\"message\":\""
                + (saves ? DatabaseAway.CANNOT_SAVE : DatabaseAway.CANNOT_READ) + "\"}");
    }

    @Test
    void whatWasSaidOfTheAnswerBegunIsNotSaidOfThisOne() throws Exception {
        request("GET", "/api/sessions", (_, answer) -> {
            HttpServletResponse begun = (HttpServletResponse) answer;
            begun.setContentLength(5);
            begun.setHeader("ETag", "\"a-picture\"");
            begun.setHeader("Content-Disposition", "attachment");
            begun.setHeader("X-Content-Type-Options", "nosniff");
            throw AWAY;
        });

        assertThat(response.getContentLength()).isEqualTo(response.getContentAsByteArray().length);
        assertThat(response.getHeader("ETag")).isNull();
        assertThat(response.getHeader("Content-Disposition")).isNull();
        assertThat(response.getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
    }

    /** Anybody can send as many as they like meanwhile, and the log keeps only so much. */
    @Test
    void whatIsRefusedIsNotLogged(CapturedOutput output) throws Exception {
        for (int i = 0; i < 100; i++) {
            filter.doFilter(new MockHttpServletRequest("POST", "/api/sessions"), new MockHttpServletResponse(),
                    (_, _) -> {
                        throw AWAY;
                    });
        }

        assertThat(output.getAll()).doesNotContain("A request needs the database");
    }

    /** The database may have gone away between two transactions of a request, the first of which is saved. */
    @Test
    void nobodyIsToldThatNothingWasChanged() {
        assertThat(DatabaseAway.CANNOT_SAVE).contains("probably", "check").doesNotContain("nothing was changed");
    }

    @Test
    void whatWorksIsLeftAlone() throws Exception {
        request("GET", "/api/sessions", (_, answer) -> answer.getWriter().write("fine"));

        assertThat(response.getStatus()).isEqualTo(200);
        assertThat(response.getContentAsString()).isEqualTo("fine");
    }

    /** Nobody knows then whether the change was made, so nobody is told that it was not. */
    @Test
    void aConnectionThatBrokeIsAServerError() {
        RuntimeException broke = new IllegalStateException(new SQLException("broken", "08006"));

        assertThatThrownBy(() -> request("PUT", "/api/sessions", (_, _) -> {
            throw broke;
        })).isSameAs(broke);
    }

    @Test
    void anAnswerUnderWayAndAPageOutsideTheApiAreLeftAsTheyAre() {
        assertThatThrownBy(() -> request("GET", "/api/sessions", (_, answer) -> {
            answer.flushBuffer();
            throw AWAY;
        })).isSameAs(AWAY);
        assertThatThrownBy(() -> request("GET", "/login/oauth2/code/google", (_, _) -> {
            throw AWAY;
        })).isSameAs(AWAY);
    }
}
