package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.util.LinkedMultiValueMap;
import se.eris.rrpg.remoterpg.ApplicationTest;

import static org.assertj.core.api.Assertions.assertThat;

/** The sessions in the database read their attributes through the filter ({@link SessionAttributeReading}). */
@ApplicationTest
class SessionAttributeFilterTests {

    @Autowired
    JdbcIndexedSessionRepository sessions;

    @Test
    void anAttributeOfAKindSessionsDoNotHold_readsAsNone_andTheRestOfTheSessionStays() {
        Session read = savedAndReadAgain(sessions);

        assertThat(read.<String>getAttribute("kept")).isEqualTo("a value");
        assertThat(read.<Object>getAttribute("outside")).isNull();
        sessions.deleteById(read.getId());
    }

    /** A session with an attribute of a kind sessions hold and one of a kind they do not, saved and read again. */
    private static <S extends Session> Session savedAndReadAgain(SessionRepository<S> repository) {
        S session = repository.createSession();
        session.setAttribute("kept", "a value");
        session.setAttribute("outside", new LinkedMultiValueMap<String, String>());
        repository.save(session);
        S read = repository.findById(session.getId());
        assertThat(read).isNotNull();
        return read;
    }
}
