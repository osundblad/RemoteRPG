package se.eris.rrpg.remoterpg.security;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.CountedSql;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.store.DelayedWrites;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The sessions kept in memory in front of Spring Session's own, in the application's database: with the attributes
 * the app keeps there, as the JSON they are stored as. Kept here with a delay of an hour, as the tests' own settings
 * have none: when a session was used is written when a test says so.
 */
@ApplicationTest
class KeptSessionsInTheDatabaseTests {

    @Autowired
    FindByIndexNameSessionRepository<? extends Session> ofTheApp;
    @Autowired
    KeptSessions keptByTheApp;
    @Autowired
    DelayedWrites playState;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    CountedSql.Counter sql;

    private TransactionTemplate own;
    private KeptSessions kept;
    private KeptSessionRepository<?> sessions;

    @BeforeEach
    void keptWithADelay() {
        own = new TransactionTemplate(transactions);
        own.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        kept = new KeptSessions(jdbc, own, true, 100, Duration.ofHours(1), Clock.systemUTC());
        assertThat(ofTheApp).isInstanceOf(KeptSessionRepository.class);
        sessions = ((KeptSessionRepository<?>) ofTheApp).keptIn(kept);
    }

    private static SessionLogin.Kept login() {
        return new SessionLogin.Kept(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER),
                System.currentTimeMillis(), 0, null);
    }

    private static String nameOf(SessionLogin.Kept login) {
        return SessionLogin.PREFIX + login.login().participantId();
    }

    /** A session as stored when the request that logged its browser in ended; its id. */
    private String loggedIn(SessionLogin.Kept login) {
        KeptSessionRepository.Copy made = sessions.createSession();
        made.setAttribute(nameOf(login), login);
        made.setMaxInactiveInterval(SessionLogin.KEPT_LOGGED_IN);
        sessions.save(made);
        return made.getId();
    }

    private List<String> sessionStatements() {
        return sql.statements().stream()
                .filter(statement -> statement.toUpperCase(Locale.ROOT).contains("SPRING_SESSION")).toList();
    }

    private Map<String, Object> row(String id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select last_access_time, expiry_time from spring_session where session_id = ?", id);
        assertThat(rows).as("the rows of the id").hasSizeLessThanOrEqualTo(1);
        return rows.isEmpty() ? Map.of() : rows.getFirst();
    }

    private List<String> storedAttributes(String id) {
        return jdbc.queryForList("select a.attribute_name from spring_session_attributes a join spring_session s"
                + " on s.primary_id = a.session_primary_id where s.session_id = ? order by 1", String.class, id);
    }

    @Test
    void theAppsOwnSessionsAreKept() {
        assertThat(keptByTheApp.enabled()).isTrue();
        assertThat(keptByTheApp.isRunning()).isTrue();
    }

    /** There is only so much time at a stop, and the play state is what must not be lost. */
    @Test
    void theSessionsAreWrittenAtTheStopOnceThePlayStateIsSafe() {
        assertThat(keptByTheApp.getPhase()).isLessThan(playState.getPhase());
    }

    @Test
    void aSessionWithALoginIsReadOnce_andItsRequestsSendNothing() {
        SessionLogin.Kept login = login();
        String id = loggedIn(login);
        assertThat(KeptSessionRepository.isKept(sessions.findById(id))).isTrue();
        sql.clear();

        KeptSessionRepository.Copy copy = sessions.findById(id);
        copy.setLastAccessedTime(Instant.now());
        // What every login of the browser does: the login as it is, and how long the session is kept
        copy.setAttribute(nameOf(login), copy.getAttribute(nameOf(login)));
        copy.setMaxInactiveInterval(SessionLogin.KEPT_LOGGED_IN);
        sessions.save(copy);

        assertThat(copy.<SessionLogin.Kept>getAttribute(nameOf(login))).isEqualTo(login);
        assertThat(sessionStatements()).isEmpty();
    }

    @Test
    void whenASessionWasUsedIsWrittenByTheFlush_andWithItWhenItRunsOut() {
        String id = loggedIn(login());
        KeptSessionRepository.Copy copy = sessions.findById(id);
        long before = (Long) row(id).get("last_access_time");
        Instant used = Instant.ofEpochMilli(before).plus(5, ChronoUnit.MINUTES);

        copy.setLastAccessedTime(used);
        sessions.save(copy);
        assertThat(row(id)).as("before the flush").containsEntry("last_access_time", before);
        kept.flush();

        assertThat(row(id)).containsEntry("last_access_time", used.toEpochMilli())
                .containsEntry("expiry_time", used.plus(SessionLogin.KEPT_LOGGED_IN).toEpochMilli());
        sql.clear();
        kept.flush();
        assertThat(sessionStatements()).as("written once").isEmpty();
    }

    @Test
    void anotherLoginIsInTheDatabaseAsItsRequestEnds_andALogoutToo() {
        SessionLogin.Kept first = login();
        SessionLogin.Kept second = login();
        String id = loggedIn(first);
        KeptSessionRepository.Copy copy = sessions.findById(id);

        copy.setAttribute(nameOf(second), second);
        sessions.save(copy);

        assertThat(storedAttributes(id)).containsExactlyInAnyOrder(nameOf(first), nameOf(second));
        KeptSessionRepository.Copy next = sessions.findById(id);
        assertThat(KeptSessionRepository.isKept(next)).isTrue();
        assertThat(next.<SessionLogin.Kept>getAttribute(nameOf(second))).isEqualTo(second);

        next.removeAttribute(nameOf(first));
        sessions.save(next);

        assertThat(storedAttributes(id)).containsExactly(nameOf(second));
        assertThat(sessions.findById(id).getAttributeNames()).containsExactly(nameOf(second));
    }

    @Test
    void aKeptSessionGivenANewIdHasItInTheDatabase_andTheOldIdOpensNothing() {
        SessionLogin.Kept login = login();
        String old = loggedIn(login);
        KeptSessionRepository.Copy copy = sessions.findById(old);
        assertThat(KeptSessionRepository.isKept(copy)).isTrue();

        String given = copy.changeSessionId();
        sessions.save(copy);

        assertThat(row(old)).isEmpty();
        assertThat(row(given)).isNotEmpty();
        assertThat(storedAttributes(given)).containsExactly(nameOf(login));
        assertThat(sessions.findById(old)).isNull();
        assertThat(sessions.findById(given).<SessionLogin.Kept>getAttribute(nameOf(login))).isEqualTo(login);
    }

    @Test
    void anEndedSessionIsGoneFromTheDatabaseAndFromMemory() {
        String id = loggedIn(login());
        sessions.findById(id);

        sessions.deleteById(id);

        assertThat(row(id)).isEmpty();
        assertThat(kept.kept(id)).isNull();
        assertThat(sessions.findById(id)).isNull();
    }

    /** By hand, which is done with the server stopped (docs/production.md): a running one finds out when it writes. */
    @Test
    void aSessionWhoseRowWasDeletedThereIsLetGoByTheFlushAfterItsUse() {
        String id = loggedIn(login());
        sessions.findById(id);
        own.executeWithoutResult(_ -> jdbc.update("delete from spring_session where session_id = ?", id));

        KeptSessionRepository.Copy copy = sessions.findById(id);
        copy.setLastAccessedTime(Instant.now().plusSeconds(1));
        sessions.save(copy);
        kept.flush();

        assertThat(kept.kept(id)).isNull();
        assertThat(sessions.findById(id)).isNull();
    }
}
