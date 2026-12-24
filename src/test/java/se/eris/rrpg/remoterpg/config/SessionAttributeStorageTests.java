package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.LinkedMultiValueMap;
import se.eris.rrpg.remoterpg.ApplicationTest;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.ObjectInputStream;
import java.io.ObjectOutputStream;
import java.io.Serial;
import java.io.Serializable;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The sessions in the database keep their attributes as JSON ({@code SessionAttributeJson}), never Java's. */
@ApplicationTest
class SessionAttributeStorageTests {

    @Autowired
    FindByIndexNameSessionRepository<? extends Session> sessions;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;

    /** Set when an object of it is read as Java serialization. */
    static final AtomicBoolean MADE = new AtomicBoolean();

    /** An object that says so when Java serialization reads it, as an object whose reading does harm would act. */
    static final class Telling implements Serializable {
        @Serial
        private static final long serialVersionUID = 1L;

        @Serial
        private void readObject(ObjectInputStream in) throws IOException, ClassNotFoundException {
            in.defaultReadObject();
            MADE.set(true);
        }
    }

    private static byte[] javaSerialized(Object object) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ObjectOutputStream out = new ObjectOutputStream(bytes)) {
            out.writeObject(object);
        }
        return bytes.toByteArray();
    }

    /** A session saved with the attributes. */
    private static <S extends Session> Session saved(SessionRepository<S> repository, Map<String, Object> attributes) {
        S session = repository.createSession();
        attributes.forEach(session::setAttribute);
        repository.save(session);
        return session;
    }

    @Test
    void anAttributeKeptAsJavaSerialization_isNeverRead_andTheRestOfTheSessionStays() throws Exception {
        Session session = saved(sessions, Map.of("kept", "a value", "java", "replaced below"));
        // Committed: the pool's connections come with auto-commit off
        byte[] java = javaSerialized(new Telling());
        Integer changed = new TransactionTemplate(transactions).execute(_ -> jdbc.update(
                "UPDATE SPRING_SESSION_ATTRIBUTES SET ATTRIBUTE_BYTES = ? WHERE ATTRIBUTE_NAME = 'java'"
                        + " AND SESSION_PRIMARY_ID = (SELECT PRIMARY_ID FROM SPRING_SESSION WHERE SESSION_ID = ?)",
                java, session.getId()));
        assertThat(changed).isOne();

        Session read = sessions.findById(session.getId());

        assertThat(read).isNotNull();
        assertThat(read.<String>getAttribute("kept")).isEqualTo("a value");
        assertThat(read.<Object>getAttribute("java")).isNull();
        assertThat(MADE).as("the object read").isFalse();
        sessions.deleteById(read.getId());
    }

    @Test
    void anAttributeOfAKindSessionsDoNotKeep_failsAsItIsSaved() {
        assertThatThrownBy(() -> saved(sessions, Map.of("outside", new LinkedMultiValueMap<String, String>()))).hasRootCauseInstanceOf(IllegalArgumentException.class)
                .hasStackTraceContaining("Sessions keep no attribute of this kind");
    }
}
