package se.eris.rrpg.remoterpg.store;

import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.TransactionTimedOutException;

import java.net.SocketException;
import java.sql.SQLException;
import java.sql.SQLNonTransientConnectionException;
import java.sql.SQLTransientConnectionException;
import java.util.Set;

/**
 * Whether a failure to write says that the database could not be reached (it is restarting, the network is down, the
 * pool gave no connection in time, the time the transaction had is up), rather than that it refused what was written:
 * then nothing is wrong with the changes, and they are written once it can be reached again.
 */
final class DatabaseAway {

    /** The longest chain of causes looked through. */
    private static final int DEPTH = 16;
    /**
     * How Postgres' states start of a connection that failed, a server without the means to go on (no connection, disk
     * or memory left), one that was stopped or is being, and one whose disk fails.
     */
    private static final Set<String> AWAY = Set.of("08", "53", "57", "58");

    /** Postgres' states of a transaction given up over a row another has: not had in time, a deadlock, a conflict. */
    private static final Set<String> LOCKED = Set.of("55P03", "40P01", "40001");

    private DatabaseAway() {
    }

    static boolean is(Throwable failure) {
        boolean seemsSo = false;
        Throwable cause = failure;
        for (int depth = 0; cause != null && depth < DEPTH; depth++) {
            if (cause instanceof CannotCreateTransactionException
                    || cause instanceof TransactionTimedOutException
                    || cause instanceof SQLTransientConnectionException
                    || cause instanceof SQLNonTransientConnectionException
                    || cause instanceof SocketException) {
                return true;
            }
            if (cause instanceof SQLException sql && sql.getSQLState() != null) {
                // What the database said itself: Spring takes a statement over its limits (class 54) as this too
                return AWAY.stream().anyMatch(sql.getSQLState()::startsWith);
            }
            seemsSo |= cause instanceof DataAccessResourceFailureException
                    || cause instanceof TransientDataAccessResourceException;
            cause = cause.getCause();
        }
        return seemsSo;
    }

    /** Whether the database refuses the values of a statement, and will each time it is sent. */
    static boolean refusesValues(Throwable failure) {
        Throwable cause = failure;
        for (int depth = 0; cause != null && depth < DEPTH; depth++) {
            if (cause instanceof DataIntegrityViolationException
                    || cause instanceof SQLException sql && String.valueOf(sql.getSQLState()).startsWith("54")) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }

    /**
     * Whether a failure to write says nothing against what was written, so that the same may be written a little later:
     * the database could not be reached, or another transaction held a row for too long.
     */
    static boolean orBusy(Throwable failure) {
        if (is(failure)) {
            return true;
        }
        Throwable cause = failure;
        for (int depth = 0; cause != null && depth < DEPTH; depth++) {
            if (cause instanceof PessimisticLockingFailureException
                    || cause instanceof SQLException sql && LOCKED.contains(String.valueOf(sql.getSQLState()))) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }
}
