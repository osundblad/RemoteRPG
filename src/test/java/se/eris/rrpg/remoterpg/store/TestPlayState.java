package se.eris.rrpg.remoterpg.store;

import jakarta.persistence.EntityManagerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The play state of campaigns made in a test, without a database: for plain tests of what reads and changes it (the
 * board's records, the fog). Transactions are Spring's own handling of them, with nothing written anywhere.
 */
public final class TestPlayState {

    private final CampaignLoader loader = mock(CampaignLoader.class);
    private final FakeTransactions transactions = new FakeTransactions();
    private final CampaignStore store = new CampaignStore(loader, mock(JdbcTemplate.class), System::currentTimeMillis,
            Runnable::run);
    private final CampaignOrder order = new CampaignOrder();
    private final PlayState state = new PlayState(store, order, mock(RowWriter.class), mock(DelayedWrites.class),
            mock(EntityManagerFactory.class), transactions, mock(JdbcTemplate.class));

    /** A campaign of these entities, its {@code GameSession} among them, as if read from the database. */
    @SuppressWarnings({"unchecked", "rawtypes"})
    public TestPlayState campaign(UUID campaignId, Object... entities) {
        Map<Kind<?>, List<Stored>> stored = new HashMap<>();
        for (Object entity : entities) {
            Kind kind = Kinds.of(entity.getClass());
            stored.computeIfAbsent(kind, _ -> new ArrayList<>()).add((Stored) kind.toStored().apply(entity));
        }
        when(loader.load(campaignId)).thenReturn(CampaignRows.of(campaignId, stored));
        store.committed(campaignId); // in memory, so its maps are known by id
        return this;
    }

    public PlayState state() {
        return state;
    }

    public CampaignOrder order() {
        return order;
    }

    public PlatformTransactionManager transactions() {
        return transactions;
    }

    /** Runs {@code work} in a transaction that commits, unless it throws. */
    public void inTransaction(Runnable work) {
        transactions.inTransaction(work);
    }

    /** Runs {@code work} in a read-only transaction. */
    public void readOnly(Runnable work) {
        transactions.readOnly(work);
    }

    /** How many things the transaction under way holds a copy of, to compare with their rows as it commits. */
    public int copies() {
        UnitOfWork unit = (UnitOfWork) TransactionSynchronizationManager.getResource(state);
        return unit == null ? 0 : unit.copies();
    }
}
