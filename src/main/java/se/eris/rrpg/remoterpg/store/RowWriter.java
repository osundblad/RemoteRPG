package se.eris.rrpg.remoterpg.store;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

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

    private final JdbcTemplate jdbc;

    public RowWriter(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** Sends the statements, in their order, in the transaction under way. */
    public void send(Collection<LaterWrite> statements) {
        for (LaterWrite statement : statements) {
            jdbc.update(statement.sql(), statement.args().toArray());
        }
    }

    /**
     * Writes the changes of the campaign. A row that another campaign has under the same key is not overwritten: with
     * {@code strict} that throws (the transaction rolls back) for a kind that is not {@link Kind.Policy#DELAYED};
     * otherwise it is logged and left out, with its child rows (which are the other campaign's). Nor is it deleted.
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

    /** Upserts the rows; the ids of those another campaign has, which were not written. */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private Set<UUID> upsert(Kind<?> kind, List<Change> saved, boolean strict) {
        RowTable table = kind.table();
        List<Object[]> values = saved.stream().map(c -> table.values(c.now().row())).toList();
        int[] counts = jdbc.batchUpdate(table.upsert(), values, table.sqlTypes());
        Set<UUID> refused = new LinkedHashSet<>();
        for (int i = 0; i < counts.length; i++) {
            if (counts[i] == 0) {
                refused.add(saved.get(i).id());
            }
        }
        if (!refused.isEmpty()) {
            String message = "Another campaign has the " + kind + " with the id of " + refused;
            if (strict && kind.policy() != Kind.Policy.DELAYED) {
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
