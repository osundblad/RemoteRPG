package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentMatchers;
import org.mockito.InOrder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCallback;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** What is written of changes the database refuses; the SQL itself is tested on the database (StoreRoundTripTests). */
class RowWriterTests {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final RowWriter writer = new RowWriter(jdbc, Duration.ofSeconds(2));

    @BeforeEach
    void inATransaction() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
    }

    @AfterEach
    void done() {
        TransactionSynchronizationManager.setActualTransactionActive(false);
    }

    /** Whatever the server was told, or two seconds when it was told nothing, in milliseconds. */
    @ParameterizedTest
    @CsvSource(value = {"PT0.2S, 200", "PT3.999S, 3999", "null, 2000"}, nullValues = "null")
    void aTransactionWaitsForALockedRowAsLongAsTheSettingSays(Duration lockWait, long milliseconds) {
        JdbcTemplate database = mock(JdbcTemplate.class);

        new RowWriter(database, new StoreProperties(null, null, null, lockWait, null)).waitBrieflyForLocks();

        verify(database).execute(eq("set local lock_timeout = " + milliseconds),
                ArgumentMatchers.<PreparedStatementCallback<Boolean>>any());
    }

    /** A token whose id another campaign has: its states, wounds and weapons are that campaign's, and stay. */
    @Test
    void aRowOfAnotherCampaignIsRefused_andItsChildRowsStay() {
        Token token = new Token(UUID.randomUUID(), UUID.randomUUID(), TokenType.PC, "Hero", 0, 0, "#fff", null, null);
        Change change = new Change(Kinds.TOKEN, token.getId(), Kinds.TOKEN.toStored().apply(token), true);
        when(jdbc.batchUpdate(eq(Kinds.TOKEN.table().upsert()), anyList(), any(int[].class)))
                .thenReturn(new int[]{0});

        assertThatThrownBy(() -> writer.write(token.getSessionId(), List.of(change), true))
                .hasMessageContaining("Another campaign has").hasMessageContaining(token.getId().toString());
        assertThat(writer.write(token.getSessionId(), List.of(change), false)).containsExactly(change);

        for (RowTable<?> child : Kinds.TOKEN.children()) {
            verify(jdbc, never()).batchUpdate(eq(child.deleteByKey()), anyList(), any(int[].class));
            verify(jdbc, never()).batchUpdate(eq(child.insert()), anyList(), any(int[].class));
        }
    }

    /** The others are written with their child rows, and only those of another campaign are given back. */
    @Test
    void ofManyRowsOnlyThoseOfAnotherCampaignAreGivenBack() {
        UUID campaign = UUID.randomUUID();
        List<Change> tokens = Stream.of("Hero", "Orc", "Rat").map(name -> new Token(campaign, UUID.randomUUID(),
                TokenType.NPC, name, 0, 0, "#fff", null, null)).map(token -> new Change(Kinds.TOKEN, token.getId(),
                Kinds.TOKEN.toStored().apply(token), true)).toList();
        when(jdbc.batchUpdate(eq(Kinds.TOKEN.table().upsert()), anyList(), any(int[].class)))
                .thenReturn(new int[]{1, 0, 1});

        assertThat(writer.write(campaign, tokens, false)).containsExactly(tokens.get(1));
        when(jdbc.batchUpdate(eq(Kinds.TOKEN.table().upsert()), anyList(), any(int[].class)))
                .thenReturn(new int[]{0, 0, 1});
        assertThatThrownBy(() -> writer.write(campaign, tokens, true)).as("how many, and the first")
                .hasMessageContaining("2 changes").hasMessageContaining(tokens.get(0).id().toString())
                .hasMessageNotContaining(tokens.get(1).id().toString());

        for (RowTable<?> child : Kinds.TOKEN.children()) {
            verify(jdbc).batchUpdate(eq(child.deleteByKey()), rows(new Object[]{tokens.get(0).id()},
                    new Object[]{tokens.get(2).id()}), any(int[].class));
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

    /** Else a campaign deleted just before, of which something still waited to be written, would come back empty. */
    @Test
    void whatWaitedOfAMapIsOnlyUpdated_andLeftOutWhenTheMapIsGone() {
        UUID campaign = UUID.randomUUID();
        GameMap map = new GameMap(campaign, "Map", 0, true);
        Change turn = new Change(Kinds.GAME_MAP, map.getId(), Kinds.GAME_MAP.toStored().apply(map), true);
        when(jdbc.batchUpdate(anyString(), anyList(), any(int[].class))).thenReturn(new int[]{0});

        assertThat(writer.write(campaign, List.of(turn), false)).as("not tried again").isEmpty();

        verify(jdbc).batchUpdate(eq(Kinds.GAME_MAP.table().update()), anyList(), any(int[].class));
        verify(jdbc, never()).batchUpdate(eq(Kinds.GAME_MAP.table().upsert()), anyList(), any(int[].class));

        when(jdbc.batchUpdate(anyString(), anyList(), any(int[].class))).thenReturn(new int[]{1});
        writer.write(campaign, List.of(turn), true);
        verify(jdbc).batchUpdate(eq(Kinds.GAME_MAP.table().upsert()), anyList(), any(int[].class));
    }

    private static List<Object[]> rows(Object[]... expected) {
        return argThat(rows -> rows != null && Arrays.deepEquals(rows.toArray(), expected));
    }

    @Test
    void theLogsStatementsAreSentInTheirOrder_withTheirValues() {
        List<Object> values = new ArrayList<>(Arrays.asList("a-roll", null));
        LaterWrite first = new LaterWrite("insert into dice_roll (id, roll) values (?, ?)", values, 506);
        values.clear(); // the statement keeps its own

        LaterWrite second = LaterWrite.of("insert into dice_roll (id, roll) values (?, ?)", "another", "d6");
        writer.send(List.of(first, second, LaterWrite.of("update fight set ended_at = now()"), second));

        InOrder order = inOrder(jdbc);
        order.verify(jdbc).batchUpdate(eq(first.sql()), rows(new Object[]{"a-roll", null}, new Object[]{"another", "d6"}));
        order.verify(jdbc).batchUpdate(eq("update fight set ended_at = now()"), rows(new Object[0]));
        order.verify(jdbc).batchUpdate(eq(first.sql()), rows(new Object[]{"another", "d6"}));
        writer.send(List.of());
        order.verifyNoMoreInteractions();
        assertThat(second.toString()).contains("dice_roll").doesNotContain("another");
        assertThat(second.bytes()).isBetween(500, 600);
        assertThat(LaterWrite.of("x", "\u20ac".repeat(1_000)).bytes()).as("two bytes a character").isEqualTo(2_500);
        assertThatThrownBy(() -> first.args().add("more")).isInstanceOf(UnsupportedOperationException.class);
        assertThat(first).isEqualTo(LaterWrite.of("insert into dice_roll (id, roll) values (?, ?)", "a-roll", null));
    }
}
