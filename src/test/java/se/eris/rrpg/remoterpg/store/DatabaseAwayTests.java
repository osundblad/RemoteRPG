package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.jdbc.CannotGetJdbcConnectionException;
import org.springframework.jdbc.UncategorizedSQLException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.TransactionSystemException;
import org.springframework.transaction.TransactionTimedOutException;

import java.net.ConnectException;
import java.sql.SQLException;
import java.sql.SQLNonTransientConnectionException;
import java.sql.SQLTransientConnectionException;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/** A failure says the database could not be reached, or that it refused something: told by the failure and its causes. */
class DatabaseAwayTests {

    static Stream<Throwable> away() {
        return Stream.of(
                new DataAccessResourceFailureException("no connection"),
                new CannotGetJdbcConnectionException("no connection"),
                new TransientDataAccessResourceException("the pool gave none in time"),
                new CannotCreateTransactionException("could not open a connection"),
                new TransactionTimedOutException("the time is up"),
                new IllegalStateException(new SQLTransientConnectionException("request timed out after 3000ms")),
                new IllegalStateException(new SQLNonTransientConnectionException("refused")),
                new UncategorizedSQLException("write", "insert", new SQLException("terminating", "57P01")),
                new UncategorizedSQLException("write", "insert", new SQLException("broken", "08006")),
                new DataAccessResourceFailureException("write", new SQLException("disk full", "53100")),
                new IllegalStateException(new SQLTransientConnectionException("no connection", "28P01")),
                new TransactionSystemException("commit", new IllegalStateException(new ConnectException("refused"))));
    }

    /** Spring takes what Postgres says of a statement over its limits as a resource that failed. */
    private static Throwable overTheLimits() {
        return new DataAccessResourceFailureException("write", new SQLException("row is too big", "54000"));
    }

    @Test
    void someFailuresAreOfTheValues_whichAreRefusedEachTime() {
        assertThat(DatabaseAway.refusesValues(overTheLimits())).isTrue();
        assertThat(DatabaseAway.refusesValues(new IllegalStateException(new DataIntegrityViolationException("no"))))
                .isTrue();
        assertThat(DatabaseAway.refusesValues(new UncategorizedSQLException("write", "insert",
                new SQLException("read-only", "25006")))).isFalse();
        assertThat(DatabaseAway.refusesValues(new IllegalStateException("no"))).isFalse();
    }

    @Test
    void onlyThePoolGivesNoConnection_aBrokenOneMayHaveSentSomething() {
        assertThat(DatabaseAway.gaveNoConnection(new CannotCreateTransactionException("could not open one",
                new SQLTransientConnectionException("request timed out after 3000ms")))).isTrue();
        assertThat(DatabaseAway.gaveNoConnection(new UncategorizedSQLException("write", "insert",
                new SQLException("broken", "08006")))).isFalse();
        assertThat(DatabaseAway.gaveNoConnection(new IllegalStateException("something else"))).isFalse();
    }

    static Stream<Throwable> refused() {
        Throwable deep = new IllegalStateException("the innermost");
        for (int i = 0; i < 40; i++) {
            deep = new IllegalStateException(deep);
        }
        return Stream.of(
                new IllegalStateException("refused"),
                new DataIntegrityViolationException("too long"),
                new UncategorizedSQLException("write", "insert", new SQLException("duplicate key", "23505")),
                new UncategorizedSQLException("write", "insert", new SQLException("no state")),
                overTheLimits(),
                new IllegalStateException(deep));
    }

    @ParameterizedTest
    @MethodSource("away")
    void theDatabaseCouldNotBeReached(Throwable failure) {
        assertThat(DatabaseAway.is(failure)).isTrue();
        assertThat(DatabaseAway.orBusy(failure)).isTrue();
    }

    static Stream<Throwable> busy() {
        return Stream.of(
                new CannotAcquireLockException("locked"),
                new UncategorizedSQLException("write", "insert", new SQLException("lock timeout", "55P03")),
                new IllegalStateException(new SQLException("deadlock detected", "40P01")));
    }

    @ParameterizedTest
    @MethodSource("busy")
    void theDatabaseWasOnlyBusy(Throwable failure) {
        assertThat(DatabaseAway.is(failure)).isFalse();
        assertThat(DatabaseAway.orBusy(failure)).isTrue();
    }

    @ParameterizedTest
    @MethodSource("refused")
    void theDatabaseRefusedSomething_orSomethingElseFailed(Throwable failure) {
        assertThat(DatabaseAway.is(failure)).isFalse();
        assertThat(DatabaseAway.orBusy(failure)).isFalse();
    }
}
