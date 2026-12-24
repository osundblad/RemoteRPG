package se.eris.rrpg.remoterpg.store;

import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.dao.TransientDataAccessResourceException;
import org.springframework.transaction.CannotCreateTransactionException;

import java.net.SocketException;
import java.sql.SQLException;
import java.sql.SQLNonTransientConnectionException;
import java.sql.SQLTransientConnectionException;
import java.util.Set;

/**
 * Whether a failure to write says that the database could not be reached (it is restarting, the network is down, the
 * pool gave no connection in time), rather than that it refused what was written: then nothing is wrong with the
 * changes, and they are written once it can be reached again.
 */
final class DatabaseAway {

    /** The longest chain of causes looked through. */
    private static final int DEPTH = 16;
    /** Postgres' states of a server that is shutting down, or cannot take connections now. */
    private static final Set<String> SHUTTING_DOWN = Set.of("57P01", "57P02", "57P03");

    /** Postgres' states of a transaction given up over a row another has: not had in time, a deadlock, a conflict. */
    private static final Set<String> LOCKED = Set.of("55P03", "40P01", "40001");

    private DatabaseAway() {
    }

    static boolean is(Throwable failure) {
        Throwable cause = failure;
        for (int depth = 0; cause != null && depth < DEPTH; depth++) {
            if (cause instanceof DataAccessResourceFailureException
                    || cause instanceof TransientDataAccessResourceException
                    || cause instanceof CannotCreateTransactionException
                    || cause instanceof SQLTransientConnectionException
                    || cause instanceof SQLNonTransientConnectionException
                    || cause instanceof SocketException
                    || cause instanceof SQLException sql && connectionState(sql.getSQLState())) {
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

    /** Whether the SQL state is of a connection that failed (class 08) or of a server that is going down. */
    private static boolean connectionState(String state) {
        return state != null && (state.startsWith("08") || SHUTTING_DOWN.contains(state));
    }
}
