package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What is written of changes the database refuses; the SQL itself is tested on the database (StoreRoundTripTests). */
class RowWriterTests {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final RowWriter writer = new RowWriter(jdbc);

    @BeforeEach
    void inATransaction() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
    }

    @AfterEach
    void done() {
        TransactionSynchronizationManager.setActualTransactionActive(false);
    }

    /** A token whose id another campaign has: its states, wounds and weapons are that campaign's, and stay. */
    @Test
    void aRowOfAnotherCampaignIsLeftOutWithItsChildRows() {
        Token token = new Token(UUID.randomUUID(), UUID.randomUUID(), TokenType.PC, "Hero", 0, 0, "#fff", null, null);
        Change change = new Change(Kinds.TOKEN, token.getId(), Kinds.TOKEN.toStored().apply(token), true);
        when(jdbc.batchUpdate(eq(Kinds.TOKEN.table().upsert()), anyList(), any(int[].class)))
                .thenReturn(new int[]{0});

        writer.write(token.getSessionId(), List.of(change), false);

        for (RowTable<?> child : Kinds.TOKEN.children()) {
            verify(jdbc, never()).batchUpdate(eq(child.deleteByKey()), anyList(), any(int[].class));
            verify(jdbc, never()).batchUpdate(eq(child.insert()), anyList(), any(int[].class));
        }
    }

    @Test
    void aRowWrittenHasItsChildRowsWrittenAgain() {
        Token token = new Token(UUID.randomUUID(), UUID.randomUUID(), TokenType.PC, "Hero", 0, 0, "#fff", null, null);
        Change change = new Change(Kinds.TOKEN, token.getId(), Kinds.TOKEN.toStored().apply(token), true);
        when(jdbc.batchUpdate(anyString(), anyList(), any(int[].class))).thenReturn(new int[]{1});

        writer.write(token.getSessionId(), List.of(change), false);

        for (RowTable<?> child : Kinds.TOKEN.children()) {
            verify(jdbc).batchUpdate(eq(child.deleteByKey()), anyList(), any(int[].class));
        }
    }

    @Test
    void aThingIsDeletedOnlyAsTheCampaigns() {
        UUID campaign = UUID.randomUUID();
        UUID wall = UUID.randomUUID();

        writer.write(campaign, List.of(new Change(Kinds.WALL, wall, null, false)), true);

        verify(jdbc).batchUpdate(eq(Kinds.WALL.table().deleteInCampaign()),
                argThat((List<Object[]> rows) -> rows.size() == 1 && Arrays.equals(rows.getFirst(),
                        new Object[]{wall, campaign})), any(int[].class));
    }
}
