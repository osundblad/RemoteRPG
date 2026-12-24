package se.eris.rrpg.remoterpg.store;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCallback;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.Savepoint;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Writes changes of the play state with plain SQL, in the order the foreign keys need: deletions first, of the things
 * that point at others before those they point at; then the rows that are new or changed, the other way round. A
 * thing's child rows are written again as a whole when they changed. Runs in the caller's transaction, which there
 * must be.
 */
@Component
public class RowWriter {

    private static final Logger LOG = LoggerFactory.getLogger(RowWriter.class);

    /** How long a transaction that writes the play state waits for a row another transaction has locked. */
    static final long LOCK_WAITS_MS = 2_000;

    private final JdbcTemplate jdbc;

    public RowWriter(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Sends the statements, in their order, in the transaction under way: those alike that follow each other as one. */
    public void send(Collection<LaterWrite> statements) {
        List<Object[]> values = new ArrayList<>();
        String sql = null;
        for (LaterWrite statement : statements) {
            if (sql != null && !sql.equals(statement.sql())) {
                jdbc.batchUpdate(sql, values);
                values = new ArrayList<>();
            }
            sql = statement.sql();
            values.add(statement.args().toArray());
        }
        if (sql != null) {
            jdbc.batchUpdate(sql, values);
        }
    }

    /** {@link #send}, as {@link #writeOrLeave}: the caller's transaction goes on when the database refuses one. */
    public void sendOrLeave(Collection<LaterWrite> statements) {
        orLeave(() -> send(statements));
    }

    /**
     * Writes the changes of the campaign. A row that another campaign has under the same key is not overwritten: with
     * {@code strict} that throws (the transaction rolls back), otherwise it is logged and left out, with its child rows
     * (which are the other campaign's). Nor is it deleted. Without {@code strict} a campaign or a map (the policy
     * {@link Kind.Policy#STRUCTURE}) is only updated, as it was written when it was made: one the database has no
     * longer is not put back.
     */
    public void write(UUID campaign, Collection<Change> changes, boolean strict) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            // Connections come with auto-commit off: what is written without a transaction is rolled back.
            throw new IllegalStateException("The play state is written in a transaction only");
        }
        List<Kind<?>> order = Kinds.ALL;
        for (Kind<?> kind : order.reversed()) {
            boolean ofCampaign = kind.table().ofCampaign();
            List<Object[]> ids = changes.stream().filter(c -> c.kind() == kind && c.now() == null)
                    .map(c -> ofCampaign ? new Object[]{c.id(), campaign} : new Object[]{c.id()}).toList();
            if (!ids.isEmpty()) {
                jdbc.batchUpdate(kind.table().deleteInCampaign(), ids, ofCampaign
                        ? new int[]{java.sql.Types.OTHER, java.sql.Types.OTHER}
                        : new int[]{java.sql.Types.OTHER});
            }
        }
        for (Kind<?> kind : order) {
            List<Change> saved = changes.stream().filter(c -> c.kind() == kind && c.now() != null).toList();
            if (saved.isEmpty()) {
                continue;
            }
            Set<UUID> refused = upsert(kind, saved, strict);
            List<Change> withChildren = saved.stream()
                    .filter(c -> c.childrenChanged() && !refused.contains(c.id())).toList();
            for (int i = 0; i < kind.children().size(); i++) {
                writeChildren(kind.children().get(i), i, withChildren);
            }
        }
    }

    /**
     * {@link #write}, not strictly, in the middle of the caller's transaction, which goes on when the database refuses
     * them: then none of these changes is written, and this throws what it said. When the database cannot be reached
     * the transaction is lost too.
     */
    public void writeOrLeave(UUID campaign, Collection<Change> changes) {
        orLeave(() -> write(campaign, changes, false));
    }

    private void orLeave(Runnable work) {
        Savepoint before = jdbc.execute((ConnectionCallback<Savepoint>) Connection::setSavepoint);
        try {
            work.run();
        } catch (RuntimeException e) {
            jdbc.execute((ConnectionCallback<Void>) connection -> {
                connection.rollback(before);
                return null;
            });
            throw e;
        }
        jdbc.execute((ConnectionCallback<Void>) connection -> {
            connection.releaseSavepoint(before);
            return null;
        });
    }

    /**
     * From here on the transaction under way waits for a row another has locked only for {@link #LOCK_WAITS_MS}, then
     * it fails: the caller holds up others meanwhile (its campaign's writing, or its turn).
     */
    public void waitBrieflyForLocks() {
        jdbc.execute("set local lock_timeout = " + LOCK_WAITS_MS,
                (PreparedStatementCallback<Boolean>) PreparedStatement::execute);
    }

    /**
     * From here on the transaction under way fails when the database has not answered a statement after so long, as
     * one that hangs never would. The pool sets the connection back when the transaction ends.
     */
    public void waitForAnswers(int millis) {
        jdbc.execute((ConnectionCallback<Void>) connection -> {
            connection.setNetworkTimeout(Runnable::run, millis);
            return null;
        });
    }

    /** Upserts the rows; the ids of those another campaign has, which were not written. */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private Set<UUID> upsert(Kind<?> kind, List<Change> saved, boolean strict) {
        RowTable table = kind.table();
        boolean update = !strict && kind.policy() == Kind.Policy.STRUCTURE;
        List<Object[]> values = saved.stream()
                .map(c -> update ? table.updateValues(c.now().row()) : table.values(c.now().row())).toList();
        int[] counts = update ? jdbc.batchUpdate(table.update(), values, table.updateTypes())
                : jdbc.batchUpdate(table.upsert(), values, table.sqlTypes());
        Set<UUID> refused = new LinkedHashSet<>();
        for (int i = 0; i < counts.length; i++) {
            if (counts[i] == 0) {
                refused.add(saved.get(i).id());
            }
        }
        if (!refused.isEmpty()) {
            String message = (update ? "The database has no longer the " : "Another campaign has the ") + kind
                    + " with the id of " + refused;
            if (strict) {
                throw new IllegalStateException(message);
            }
            LOG.error("{}: left out", message);
        }
        return refused;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private void writeChildren(RowTable child, int index, List<Change> changes) {
        if (changes.isEmpty()) {
            return;
        }
        jdbc.batchUpdate(child.deleteByKey(), changes.stream().map(c -> new Object[]{c.id()}).toList(),
                new int[]{java.sql.Types.OTHER});
        List<Object[]> rows = changes.stream().flatMap(c -> c.now().children(index).stream())
                .map(child::values).toList();
        if (!rows.isEmpty()) {
            jdbc.batchUpdate(child.insert(), rows, child.sqlTypes());
        }
    }
}
