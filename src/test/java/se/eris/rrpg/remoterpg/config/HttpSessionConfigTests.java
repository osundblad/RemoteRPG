package se.eris.rrpg.remoterpg.config;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.transaction.support.TransactionOperations;
import se.eris.rrpg.remoterpg.security.KeptSessionRepository;
import se.eris.rrpg.remoterpg.security.KeptSessions;
import se.eris.rrpg.remoterpg.security.SignedInRequests;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The sessions are kept in memory in front of Spring Session's own, unless that is switched off. */
class HttpSessionConfigTests {

    private final KeptSessions kept = mock(KeptSessions.class);
    private final JdbcIndexedSessionRepository inDatabase = new JdbcIndexedSessionRepository(
            mock(JdbcOperations.class), TransactionOperations.withoutTransaction());

    private BeanPostProcessor processor() {
        @SuppressWarnings("unchecked")
        ObjectProvider<KeptSessions> provider = mock(ObjectProvider.class);
        when(provider.getObject()).thenReturn(kept);
        @SuppressWarnings("unchecked")
        ObjectProvider<SignedInRequests> requests = mock(ObjectProvider.class);
        when(requests.getObject()).thenReturn(new SignedInRequests());
        return HttpSessionConfig.sessionsKeptInMemory(provider, requests);
    }

    @Test
    void theSessionsInTheDatabaseGetTheOnesKeptInMemoryInFront() {
        when(kept.enabled()).thenReturn(true);

        Object made = processor().postProcessAfterInitialization(inDatabase, "sessionRepository");

        assertThat(made).isInstanceOf(KeptSessionRepository.class);
        assertThat(((KeptSessionRepository<?>) made).createSession().getId()).hasSize(36);
    }

    /** {@code rrpg.sessions.in-memory=false}: Spring Session's own, as before any were kept. */
    @Test
    void switchedOffTheSessionsAreSpringSessionsOwn() {
        when(kept.enabled()).thenReturn(false);

        assertThat(processor().postProcessAfterInitialization(inDatabase, "sessionRepository")).isSameAs(inDatabase);
    }

    @Test
    void noOtherBeanIsTouched() {
        Object other = new Object();

        assertThat(processor().postProcessAfterInitialization(other, "other")).isSameAs(other);
    }
}
