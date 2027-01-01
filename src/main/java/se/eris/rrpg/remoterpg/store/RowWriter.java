package se.eris.rrpg.remoterpg.store;

import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCallback;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.Savepoint;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Writes changes of the play state with plain SQL, in the order the foreign keys need: deletions first, of the things
 * that point at others before those they point at; then the rows that are new or changed, the other way round. A
 * thing's child rows are written again as a whole when they changed. Runs in the caller's transaction, which there
 * must be.
 */
@Slf4j
@Component
public class RowWriter {

    private final JdbcTemplate jdbc;
    /** How long a transaction that writes the play state waits for a row another transaction has locked. */
    private final long lockWaitMs;

    @Autowired
    public RowWriter(JdbcTemplate jdbc, StoreProperties properties) {
        this(jdbc, properties.lockWait());
    }

    RowWriter(JdbcTemplate jdbc, Duration lockWait) {
        this.jdbc = jdbc;
        this.lockWaitMs = lockWait.toMillis();
    }

    /**
     * The transaction under way is a save of the campaign with this id (see {@link Unwritten}): the last thing it
     * writes, as the campaign itself may be new.
     */
    public void saved(UUID campaign, UUID save) {
        jdbc.update("insert into campaign_save (session_id, save_id) values (?, ?)"
                + " on conflict (session_id) do update set save_id = excluded.save_id", campaign, save);
    }

    /** The id of the latest save of each campaign. */
    public Map<UUID, UUID> saves() {
        Map<UUID, UUID> saves = new HashMap<>();
        jdbc.query("select session_id, save_id from campaign_save",
                rs -> {
                    saves.put(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class));
                });
        return saves;
    }

    /** The id of the campaign's latest save, whose row the transaction under way locks; null when there is none. */
    public @Nullable UUID saveOf(UUID campaign) {
        return jdbc.queryForList("select save_id from campaign_save where session_id = ? for update", UUID.class,
                campaign).stream().findFirst().orElse(null);
    }

    /** The version of the database's tables: that of the latest migration. */
    public @Nullable String schemaVersion() {
        return jdbc.queryForList("select version from flyway_schema_history where success and version is not null"
                + " order by installed_rank desc limit 1", String.class).stream().findFirst().orElse(null);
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
     * Writes the changes of the campaign. A row that another campaign has under the same key is not overwritten, nor
     * deleted. With {@code strict} this throws then (the transaction rolls back), as when the database refuses a row.
     * Without it, the others are written, and the changes of such rows are given back, with nothing written of them:
     * they are to be tried again, since the other campaign's row may only wait to be deleted. Without {@code strict} a
     * campaign or a map (the policy {@link Kind.Policy#STRUCTURE}) is only updated, as it was written when it was made:
     * one the database has no longer is not put back, but logged and left out.
     */
    public @NonNull List<Change> write(UUID campaign, Collection<Change> changes, boolean strict) {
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
        List<Change> taken = new ArrayList<>();
        for (Kind<?> kind : order) {
            List<Change> saved = changes.stream().filter(c -> c.kind() == kind && c.now() != null).toList();
            if (saved.isEmpty()) {
                continue;
            }
            Set<UUID> missed = upsert(kind, saved, strict);
            if (!missed.isEmpty() && !onlyUpdated(kind, strict)) {
                saved.stream().filter(c -> missed.contains(c.id())).forEach(taken::add);
            }
            List<Change> withChildren = saved.stream()
                    .filter(c -> c.childrenChanged() && !missed.contains(c.id())).toList();
            for (int i = 0; i < kind.children().size(); i++) {
                writeChildren(kind.children().get(i), i, withChildren);
            }
        }
        return taken;
    }

    /**
     * {@link #write}, not strictly, in the middle of the caller's transaction, which goes on when the database refuses
     * them: then none of these changes is written, and this throws what it said. When the database cannot be reached
     * the transaction is lost too. Gives back the changes of the rows another campaign has, as that does.
     */
    public @NonNull List<Change> writeOrLeave(UUID campaign, Collection<Change> changes) {
        List<Change> taken = new ArrayList<>();
        orLeave(() -> taken.addAll(write(campaign, changes, false)));
        return taken;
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
     * From here on the transaction under way waits for a row another has locked only for
     * {@link StoreProperties#lockWait}, then it fails: the caller holds up others meanwhile (its campaign's writing, or
     * its turn).
     */
    public void waitBrieflyForLocks() {
        jdbc.execute("set local lock_timeout = " + lockWaitMs,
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

    /** Whether rows of the kind are updated only, never inserted: see {@link #write}. */
    private static boolean onlyUpdated(Kind<?> kind, boolean strict) {
        return !strict && kind.policy() == Kind.Policy.STRUCTURE;
    }

    /**
     * Upserts the rows, or updates them; the ids of those that were not written: another campaign has them, or, of
     * those only updated, the database has them no longer.
     */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private Set<UUID> upsert(Kind<?> kind, List<Change> saved, boolean strict) {
        RowTable table = kind.table();
        boolean update = onlyUpdated(kind, strict);
        List<Object[]> values = saved.stream()
                .map(c -> update ? table.updateValues(c.now().row()) : table.values(c.now().row())).toList();
        int[] counts = update ? jdbc.batchUpdate(table.update(), values, table.updateTypes())
                : jdbc.batchUpdate(table.upsert(), values, table.sqlTypes());
        Set<UUID> missed = new LinkedHashSet<>();
        for (int i = 0; i < counts.length; i++) {
            if (counts[i] == 0) {
                missed.add(saved.get(i).id());
            }
        }
        if (!missed.isEmpty() && strict) {
            throw new IllegalStateException("Another campaign has a row with the id of " + missed.size()
                    + " changes, the first of them the " + kind + " " + missed.iterator().next());
        }
        if (!missed.isEmpty() && update) {
            log.error("The database has no longer the {} with the id of {}: left out", kind, missed);
        }
        return missed;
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
