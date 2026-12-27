package se.eris.rrpg.remoterpg.store;

import jakarta.persistence.EntityManagerFactory;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.orm.jpa.EntityManagerHolder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * Reads and changes the play state of the campaigns (see {@link CampaignStore}): what the repositories of its entities
 * use. Within a transaction through its {@link UnitOfWork}; without one, a read gets what is committed and a change
 * commits at once, in a transaction of its own, as a repository's save does without one.
 */
@Component
public class PlayState {

    private final CampaignStore store;
    private final CampaignOrder order;
    private final RowWriter writer;
    private final DelayedWrites delayed;
    private final EntityManagerFactory entityManagers;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate ownTransaction;
    private final TransactionTemplate newTransaction;
    private final TransactionTemplate asideTransaction;

    public PlayState(CampaignStore store, CampaignOrder order, RowWriter writer, DelayedWrites delayed,
                     EntityManagerFactory entityManagers, PlatformTransactionManager transactions, JdbcTemplate jdbc) {
        this.store = store;
        this.order = order;
        this.writer = writer;
        this.delayed = delayed;
        this.entityManagers = entityManagers;
        this.jdbc = jdbc;
        this.ownTransaction = new TransactionTemplate(transactions);
        this.newTransaction = new TransactionTemplate(transactions);
        this.newTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.asideTransaction = new TransactionTemplate(transactions);
        this.asideTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.asideTransaction.setReadOnly(true);
    }

    /** The thing of a campaign with an id. */
    public <E> @NonNull Optional<E> find(Kind<E> kind, @Nullable UUID campaignId, @Nullable UUID id) {
        UnitOfWork unit = unit();
        if (unit != null) {
            return Optional.ofNullable(unit.find(kind, campaignId, id));
        }
        CampaignRows rows = campaignId == null || id == null ? null : store.committed(campaignId);
        Stored stored = rows == null ? null : rows.get(kind, id);
        return Optional.ofNullable(stored == null ? null : kind.toEntity().apply(stored));
    }

    /** The thing with an id, of whichever campaign has it. */
    public <E> Optional<E> find(Kind<E> kind, UUID id) {
        return find(kind, campaignOf(kind, id), id);
    }

    /** The things of a kind in a group of a campaign (a map's), or all of them when {@code group} is null; no order. */
    public <E> List<E> findAll(Kind<E> kind, @Nullable UUID campaignId, @Nullable UUID group) {
        UnitOfWork unit = unit();
        if (unit != null) {
            return unit.findAll(kind, campaignId, group);
        }
        CampaignRows rows = campaignId == null ? null : store.committed(campaignId);
        if (rows == null) {
            return List.of();
        }
        return (group == null ? rows.all(kind) : rows.group(kind, group).stream())
                .map(kind.toEntity()).toList();
    }

    /** Saves a new or changed thing (when the transaction commits). */
    public <E> E save(Kind<E> kind, E entity) {
        return inUnit(() -> unit().save(kind, entity));
    }

    /** Saves a thing that must be new: one with the id of a thing the campaign has is refused. */
    public <E> E insert(Kind<E> kind, E entity) {
        return inUnit(() -> unit().insert(kind, entity));
    }

    /** Deletes the thing of a campaign with an id, if there is one. */
    public void delete(Kind<?> kind, @Nullable UUID campaignId, @Nullable UUID id) {
        if (campaignId == null || id == null) {
            return;
        }
        inUnit(() -> {
            unit().delete(kind, campaignId, id);
            return null;
        });
    }

    /**
     * The campaign as the transaction under way sees it, with its changes so far (as committed without one); null when
     * there is no such campaign.
     */
    public @Nullable CampaignRows current(UUID campaignId) {
        return current(campaignId, null);
    }

    /**
     * {@link #current(UUID)}, for a reader of these kinds only: the transaction's changes to other kinds may be left
     * out (it is cheaper).
     */
    public @Nullable CampaignRows current(@Nullable UUID campaignId, Set<Kind<?>> kinds) {
        if (campaignId == null) {
            return null;
        }
        UnitOfWork unit = unit();
        return unit != null ? unit.current(campaignId, kinds) : store.committed(campaignId);
    }

    /** The campaign as last committed, whatever the transaction under way changed; null when there is none. */
    public @Nullable CampaignRows committed(@Nullable UUID campaignId) {
        return campaignId == null ? null : store.committed(campaignId);
    }

    /**
     * Whether a campaign in memory has the thing as last committed, at this moment: the transaction under way sees
     * another campaign as it was when it first looked.
     */
    public boolean hasCommitted(Kind<?> kind, UUID id) {
        return store.hasCommitted(kind, id);
    }

    /**
     * The campaign of a thing (for the fog, {@code id} is its map's); null when there is no such thing. The things the
     * transaction under way made are known too.
     */
    public UUID campaignOf(Kind<?> kind, UUID id) {
        UnitOfWork unit = unit();
        if (unit != null && unit.holds(Kinds.idKind(kind), id)) {
            return unit.campaign();
        }
        return store.campaignOf(kind, id);
    }

    /**
     * The campaign a character belongs to (its tokens' and its sheet's); null when there is none. The tokens and sheets
     * the transaction under way made are known too.
     */
    public @Nullable UUID campaignOfCharacter(@Nullable UUID characterId) {
        if (characterId == null) {
            return null;
        }
        UnitOfWork unit = unit();
        if (unit != null && unit.campaign() != null) {
            // The sheet's id and the first token's are the character's.
            if (unit.holds(Kinds.CHARACTER_SHEET, characterId) || unit.holds(Kinds.TOKEN, characterId)) {
                return unit.campaign();
            }
            CampaignRows rows = unit.current(unit.campaign(), Set.of(Kinds.TOKEN, Kinds.CHARACTER_SHEET));
            if (rows != null && (rows.get(Kinds.CHARACTER_SHEET, characterId) != null
                    || rows.hasCharacter(characterId))) {
                return unit.campaign();
            }
        }
        return store.campaignOfCharacter(characterId);
    }

    /**
     * Things of a kind the database always has (campaigns, participants, maps: a new one is written as it commits)
     * straight from the database, for questions about all campaigns: {@code condition} is SQL on the kind's table as
     * {@code t}. What of them waits to be written (a campaign's game time, a map's turn) is taken from memory, so they
     * are as committed; nothing is written for it, as a reader may hold a connection already and there may be many.
     * What the transaction under way changed is not in them yet.
     */
    @SuppressWarnings({"rawtypes"})
    public <E> List<E> fromDatabase(Kind<E> kind, String condition, Object... args) {
        if (kind.policy() == Kind.Policy.DELAYED) {
            throw new IllegalArgumentException("The " + kind + " is written later: the database may not have it yet");
        }
        RowTable table = kind.table();
        return jdbc.query("select " + table.selectList("t") + " from " + table.name() + " t where " + condition,
                (rs, _) -> kind.toEntity().apply(asCommitted(kind, Stored.of(table.read(rs)))), args);
    }

    /** What the database gave, with what waits to be written of it when the campaign is in memory. */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private Stored asCommitted(Kind<?> kind, Stored read) {
        if (kind.policy() != Kind.Policy.STRUCTURE) {
            return read;
        }
        CampaignRows rows = store.ifLoaded((UUID) ((RowTable) kind.table()).value(read.row(), kind.campaignColumn()));
        Stored now = rows == null ? null : rows.get(kind, kind.id(read));
        // What does not wait is as the query found it: a commit since may have changed it
        return now != null && kind.sameButForPlay(read, now) ? now : read;
    }

    /**
     * The things of a kind of a campaign as committed when the campaign is in memory, whose changes may wait to be
     * written; empty when it is not, and the database has them all. For a reader who would rather ask the database
     * than have the whole campaign read into memory.
     */
    public <E> Optional<List<E>> ifInMemory(Kind<E> kind, UUID campaignId) {
        CampaignRows rows = store.ifLoaded(campaignId);
        return rows == null ? Optional.empty() : Optional.of(rows.all(kind).map(kind.toEntity()).toList());
    }

    /**
     * The user whose campaign it is, as last committed, or {@code nobody} when it is nobody's; null when it is not in
     * memory. It asks nothing of the database, and reads nothing else of the campaign.
     */
    public @Nullable UUID ownerIfInMemory(UUID campaignId, UUID nobody) {
        CampaignRows rows = store.ifLoaded(campaignId);
        Stored session = rows == null ? null : rows.get(Kinds.GAME_SESSION, campaignId);
        if (session == null) {
            return null;
        }
        UUID owner = ((Rows.GameSessionRow) session.row()).ownerUserId();
        return owner == null ? nobody : owner;
    }

    /**
     * The commit of the transaction under way writes everything that waits of the campaign, its own changes too: for
     * one that deletes something the campaign's things pointed at until just now, so that the database never has them
     * without it. Asked for before the transaction writes anything.
     */
    public void writeAtCommit(UUID campaignId) {
        UnitOfWork unit = unit();
        if (unit == null) {
            throw new IllegalStateException("There is no transaction to write the campaign in");
        }
        unit.writeAtCommit(campaignId);
    }

    /**
     * A statement that adds to a campaign's logs in the database (a roll, a line of a fight's log), sent with the
     * campaign's next save, after those given before it (see {@link DelayedWrites#later}): not as it is made, so
     * that play sends the database nothing between the saves. Who reads those logs in the database calls
     * {@link #sendLogs} first. False when it is not kept, as too many wait already.
     */
    public boolean later(UUID campaignId, String sql, @Nullable Object... args) {
        return delayed.later(campaignId, LaterWrite.of(sql, args));
    }

    /** {@link #later}, for a roll: when many wait, it leaves room for the campaign's fights. */
    public boolean laterRoll(UUID campaignId, String sql, @Nullable Object... args) {
        return delayed.laterRoll(campaignId, LaterWrite.of(sql, args));
    }

    /**
     * Sends the statements of the campaign's logs that wait ({@link #later}), for somebody about to read the logs in
     * the database. False when that does not go within a moment: the reader gets them without the latest lines.
     */
    public boolean sendLogs(UUID campaignId) {
        return delayed.sendLogs(campaignId);
    }

    /** Whether some of the campaign's logs wait to be sent ({@link #later}), or are being sent. */
    public boolean logsWait(UUID campaignId) {
        return delayed.logsWait(campaignId);
    }

    /**
     * {@link #sendLogs}, for somebody about to change the logs in the database (delete some of them): false when they
     * could not all be sent, and those that wait would miss the change.
     */
    public boolean sendAllLogs(UUID campaignId) {
        return delayed.sendAllLogs(campaignId);
    }

    /** Runs {@code work} once the transaction under way commits (at once without one). */
    public void afterCommit(Runnable work) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            work.run();
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                work.run();
            }
        });
    }

    /** Runs {@code work} once the transaction under way is over, whether it committed or not (at once without one). */
    public void afterCompletion(Runnable work) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            work.run();
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                work.run();
            }
        });
    }

    /** Runs {@code work} in a transaction of its own, whatever the caller is in: one per campaign it changes. */
    public void inNewTransaction(Runnable work) {
        newTransaction.executeWithoutResult(_ -> work.run());
    }

    /** {@link #inNewTransaction(Runnable)}, for work that gives something. */
    public <T> T inNewTransaction(Supplier<T> work) {
        return newTransaction.execute(_ -> work.get());
    }

    /**
     * Asks the database something in a transaction of its own, whose connection goes back at once: for a change that
     * goes on to wait for something else than the database (a thread that works out what is in view, see {@code
     * FogThreads}), as its own transaction would keep the connection meanwhile, and there are few of those for
     * everybody. The caller has asked the database nothing yet, or it would have two: nor to read its campaign, which
     * the check of the caller's login has done before the transaction began. What is asked sees only what is committed,
     * none of the caller's own changes.
     */
    public <T> T aside(Supplier<T> question) {
        return asideTransaction.execute(_ -> question.get());
    }

    /** {@link #aside(Supplier)}, for a check that throws when it refuses. */
    public void aside(Runnable check) {
        asideTransaction.executeWithoutResult(_ -> check.run());
    }

    /**
     * Runs {@code work} in a transaction of its own in the campaign's turn, and gives what it made to {@code then} once
     * it has committed, still in that turn: for a change to one of several campaigns, whose events (sent by
     * {@code then}) go out in the order of the campaign's changes (see {@link CampaignOrder}). The caller holds no
     * other campaign's turn (refused at once when it does). It waits for the turn without a connection to the database,
     * and reads the campaign, when it is not in memory, before the transaction begins, which would keep the connection.
     */
    public <T> void inCampaignTurn(UUID campaignId, Supplier<T> work, Consumer<T> then) {
        giveBackConnection();
        order.lockOnly(campaignId);
        try {
            store.committed(campaignId);
            giveBackConnection();
            then.accept(newTransaction.execute(_ -> work.get()));
        } finally {
            order.unlock(campaignId);
        }
    }

    /**
     * Runs {@code work}, which reads the campaign as committed and changes nothing, out of its turn: for what takes
     * long and is wanted again in the turn ({@link #inCampaignTurn}), called as that is. The campaign is read, when it
     * is not in memory, before the work begins, so that it keeps no connection.
     */
    public void beforeCampaignTurn(UUID campaignId, Runnable work) {
        giveBackConnection();
        store.committed(campaignId);
        giveBackConnection();
        aside(work);
    }

    /**
     * Gives back the connection that a method run in no transaction ({@code NOT_SUPPORTED}) keeps from its first
     * question to the database until it ends: suspending what is bound to the method lets go of it, and the next
     * question gets another. Only one it asked over JDBC, as {@link #fromDatabase} does: a query of a JPA repository
     * that has no transaction of its own keeps its connection, so such a method asks in one ({@link #aside(Supplier)}).
     * A transaction under way keeps its own.
     */
    private static void giveBackConnection() {
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && !TransactionSynchronizationManager.isActualTransactionActive()) {
            List<TransactionSynchronization> bound = TransactionSynchronizationManager.getSynchronizations();
            bound.forEach(TransactionSynchronization::suspend);
            bound.forEach(TransactionSynchronization::resume);
        }
    }

    /** The unit of work of the transaction under way; null without one. */
    private @Nullable UnitOfWork unit() {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            return null;
        }
        UnitOfWork unit = (UnitOfWork) TransactionSynchronizationManager.getResource(this);
        if (unit == null) {
            unit = new UnitOfWork(this, TransactionSynchronizationManager.isCurrentTransactionReadOnly());
            TransactionSynchronizationManager.bindResource(this, unit);
            TransactionSynchronizationManager.registerSynchronization(unit);
        }
        return unit;
    }

    private <T> T inUnit(Supplier<T> work) {
        if (TransactionSynchronizationManager.isActualTransactionActive()) {
            return work.get();
        }
        return ownTransaction.execute(_ -> work.get());
    }

    /** Writes what the transaction changed through JPA first, as the play state's rows may point at it. */
    void flushJpa() {
        // Only the one the transaction has: asking EntityManagerFactoryUtils would make one when there is none.
        if (TransactionSynchronizationManager.getResource(entityManagers) instanceof EntityManagerHolder holder) {
            holder.getEntityManager().flush();
        }
    }

    CampaignStore store() {
        return store;
    }

    CampaignOrder order() {
        return order;
    }

    RowWriter writer() {
        return writer;
    }

    DelayedWrites delayed() {
        return delayed;
    }
}
