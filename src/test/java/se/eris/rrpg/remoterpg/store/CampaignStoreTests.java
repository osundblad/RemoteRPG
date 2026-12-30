package se.eris.rrpg.remoterpg.store;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.RowCallbackHandler;
import se.eris.rrpg.remoterpg.Waits;
import se.eris.rrpg.remoterpg.domain.FogState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Putting a commit in place: a campaign the commit made (or imported) may have been read from the database since it
 * committed, without what is written later; the commit's state wins, also over a read still under way.
 */
class CampaignStoreTests {

    private final CampaignLoader loader = mock(CampaignLoader.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final CampaignStore store = new CampaignStore(loader, jdbc, System::currentTimeMillis, Runnable::run);

    private final GameSession session = new GameSession("Made", "JOIN1");
    private final UUID campaign = session.getId();
    private final GameMap map = new GameMap(campaign, "Map", 0, true);
    private final Token token = new Token(campaign, map.getId(), TokenType.PC, "Hero", 1, 2, "#fff", null, null);

    /** What the database has once the commit made the campaign: its token is written later. */
    private final CampaignRows inDatabase = UnitOfWorkTests.rows(campaign,
            Map.of(Kinds.GAME_SESSION, List.of(session), Kinds.GAME_MAP, List.of(map)));

    private final CampaignRows before = CampaignRows.empty(campaign);
    private final Map<Kind<?>, Map<UUID, Stored>> made = new HashMap<>(Map.of(
            Kinds.GAME_SESSION, Map.of(campaign, Kinds.GAME_SESSION.toStored().apply(session)),
            Kinds.GAME_MAP, Map.of(map.getId(), Kinds.GAME_MAP.toStored().apply(map)),
            Kinds.TOKEN, Map.of(token.getId(), Kinds.TOKEN.toStored().apply(token))));
    private final CampaignRows after = before.with(made);
    private final List<Change> changes = made.entrySet().stream()
            .flatMap(kind -> kind.getValue().entrySet().stream()
                    .map(thing -> Change.of(kind.getKey(), thing.getKey(), null, thing.getValue())))
            .toList();

    @Test
    void aCampaignTheCommitMadeIsPutInMemory() {
        store.replace(campaign, before, after, changes);

        assertThat(store.committed(campaign)).isSameAs(after);
        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isEqualTo(campaign);
    }

    /** The fog is known by its map's id, so it needs no index of its own. */
    @Test
    void theFogsCampaignIsItsMaps_andForgettingTheCampaignForgetsTheRest() {
        FogState fog = new FogState(map.getId(), new byte[0], new byte[0], null, new byte[0]);
        Stored storedFog = Kinds.FOG_STATE.toStored().apply(fog);
        Map<Kind<?>, Map<UUID, Stored>> withFog = new HashMap<>(made);
        withFog.put(Kinds.FOG_STATE, Map.of(map.getId(), storedFog));
        List<Change> all = new ArrayList<>(changes);
        all.add(Change.of(Kinds.FOG_STATE, map.getId(), null, storedFog));

        store.replace(campaign, before, before.with(withFog), all);

        assertThat(store.indexes(Kinds.FOG_STATE)).isFalse();
        assertThat(store.indexes(Kinds.GAME_MAP)).isTrue();
        assertThat(store.campaignOf(Kinds.FOG_STATE, map.getId())).isEqualTo(campaign);
        store.deleted(campaign);
        assertThat(store.campaignOf(Kinds.FOG_STATE, map.getId())).isNull();
        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isNull();
    }

    @Test
    void aCampaignTheCommitMadeThatWasReadSinceIsReplacedByTheCommit_ratherThanRefused() {
        when(loader.load(campaign)).thenReturn(inDatabase);
        assertThat(store.committed(campaign)).isSameAs(inDatabase); // read between the commit and its replace

        store.replace(campaign, before, after, changes);

        assertThat(store.committed(campaign)).isSameAs(after);
        assertThat(store.committed(campaign).get(Kinds.TOKEN, token.getId())).isNotNull();
        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isEqualTo(campaign);
    }

    @Test
    void aReadUnderWayIsWaitedFor_soThatItDoesNotOverwriteTheCommit() throws Exception {
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch read = new CountDownLatch(1);
        when(loader.load(campaign)).thenAnswer(_ -> {
            reading.countDown();
            read.await();
            return inDatabase;
        });
        Thread reader = Thread.ofPlatform().start(() -> store.committed(campaign));
        reading.await();

        Thread committer = Thread.ofPlatform().start(() -> store.replace(campaign, before, after, changes));
        awaitWaitingOrDone(committer);
        read.countDown();
        reader.join();
        committer.join();

        assertThat(store.committed(campaign)).isSameAs(after);
    }

    @Test
    void aReadThatFailedIsNoReasonToRefuseTheCommit() throws Exception {
        CountDownLatch reading = new CountDownLatch(1);
        CountDownLatch fail = new CountDownLatch(1);
        when(loader.load(campaign)).thenAnswer(_ -> {
            reading.countDown();
            fail.await();
            throw new IllegalStateException("database away");
        });
        Thread reader = Thread.ofPlatform().start(() -> {
            try {
                store.committed(campaign);
            } catch (IllegalStateException expected) {
                // the reader's own failure
            }
        });
        reading.await();
        Thread committer = Thread.ofPlatform().start(() -> store.replace(campaign, before, after, changes));
        awaitWaitingOrDone(committer);
        fail.countDown();
        reader.join();
        committer.join();

        assertThat(store.committed(campaign)).isSameAs(after);
    }

    @Test
    void aCampaignInMemoryThatChangedUnderACommitIsStillRefused() {
        when(loader.load(campaign)).thenReturn(inDatabase);
        CampaignRows read = store.committed(campaign);
        CampaignRows first = read.with(Map.of(Kinds.TOKEN, Map.of(token.getId(),
                Kinds.TOKEN.toStored().apply(token))));
        store.replace(campaign, read, first, List.of());

        assertThatThrownBy(() -> store.replace(campaign, read, first.with(Map.of()), List.of()))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("changed under a commit");
        assertThat(store.committed(campaign)).isSameAs(first);
    }


    /** The kind's ids in the database, as the store reads them once to know which ids are nobody's. */
    private void inTheDatabase(UUID... ids) {
        doAnswer(invocation -> {
            RowCallbackHandler handler = invocation.getArgument(1);
            for (UUID id : ids) {
                ResultSet row = mock(ResultSet.class);
                when(row.getObject(1, UUID.class)).thenReturn(id);
                handler.processRow(row);
            }
            return null;
        }).when(jdbc).query(any(PreparedStatementCreator.class), any(RowCallbackHandler.class));
    }

    @Test
    void anIdThatIsNobodysIsToldWithoutAskingTheDatabaseAboutIt() {
        store.replace(campaign, before, after, changes);

        assertThat(store.campaignOf(Kinds.WALL, UUID.randomUUID())).isNull();
        assertThat(store.campaignOf(Kinds.WALL, UUID.randomUUID())).isNull();
        assertThat(store.campaignOf(Kinds.WALL, null)).isNull();
        assertThat(store.campaignOfCharacter(UUID.randomUUID())).isNull();

        verify(jdbc, times(1)).queryForObject("select count(*) from wall", Long.class); // the kind's ids, read once
        verify(jdbc, never()).queryForList(anyString(), eq(UUID.class), any(Object[].class));
    }

    @Test
    void theDatabaseIsAskedAboutAThingOfACampaignThatIsNotInMemory() {
        UUID elsewhere = UUID.randomUUID();
        UUID wall = UUID.randomUUID();
        inTheDatabase(wall);
        when(jdbc.queryForList("select session_id from wall where id = ?", UUID.class, wall))
                .thenReturn(List.of(elsewhere));

        assertThat(store.campaignOf(Kinds.WALL, wall)).isEqualTo(elsewhere);
    }

    @Test
    void aThingDeletedInMemoryIsGoneWithoutAskingTheDatabase_whereItsRowMayStillBe() {
        inTheDatabase(token.getId());
        store.replace(campaign, before, after, changes);
        assertThat(store.campaignOf(Kinds.TOKEN, UUID.randomUUID())).isNull(); // the tokens' ids are read
        CampaignRows without = after.with(Map.of(Kinds.TOKEN, Map.of()));

        store.replace(campaign, after, without, List.of(Change.of(Kinds.TOKEN, token.getId(),
                Kinds.TOKEN.toStored().apply(token), null)));

        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isNull();
        verify(jdbc, never()).queryForList(anyString(), eq(UUID.class), any(Object[].class));
    }

    /** What an undo brings back has the id it had: remembered as gone, it is there again once the commit is over. */
    @Test
    void aThingBroughtBackWithItsIdIsThereAgain_withoutAskingTheDatabase() {
        inTheDatabase(token.getId());
        store.readIds();
        store.replace(campaign, before, after, changes);
        assertThat(store.hasCommitted(Kinds.TOKEN, token.getId())).isTrue();
        Stored thing = Kinds.TOKEN.toStored().apply(token);
        CampaignRows without = after.with(Map.of(Kinds.TOKEN, Map.of()));
        store.replace(campaign, after, without, List.of(Change.of(Kinds.TOKEN, token.getId(), thing, null)));
        assertThat(store.hasCommitted(Kinds.TOKEN, token.getId())).isFalse();

        store.replace(campaign, without, after, List.of(Change.of(Kinds.TOKEN, token.getId(), null, thing)));

        assertThat(store.hasCommitted(Kinds.TOKEN, token.getId())).isTrue();
        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isEqualTo(campaign);
        verify(jdbc, never()).queryForList(anyString(), eq(UUID.class), any(Object[].class));

        store.deleted(campaign); // from memory: the database is asked from now on
        when(jdbc.queryForList(anyString(), eq(UUID.class), eq(token.getId()))).thenReturn(List.of(campaign));
        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isEqualTo(campaign);
    }

    /** The first campaign's deletion says nothing of the thing the second has made with the id since. */
    @Test
    void anIdAnotherCampaignHasTakenIsNotGoneWhenTheFirstDeletesItsThing() {
        inTheDatabase(token.getId());
        store.replace(campaign, before, after, changes);
        assertThat(store.campaignOf(Kinds.TOKEN, UUID.randomUUID())).isNull(); // the tokens' ids are read
        UUID another = UUID.randomUUID();
        Stored thing = Kinds.TOKEN.toStored().apply(token);
        CampaignRows none = CampaignRows.empty(another);
        store.replace(another, none, none.with(Map.of(Kinds.TOKEN, Map.of(token.getId(), thing))),
                List.of(Change.of(Kinds.TOKEN, token.getId(), null, thing)));

        store.replace(campaign, after, after.with(Map.of(Kinds.TOKEN, Map.of())),
                List.of(Change.of(Kinds.TOKEN, token.getId(), thing, null)));
        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isEqualTo(another);
        store.deleted(another); // from memory: the database is asked from now on
        when(jdbc.queryForList(anyString(), eq(UUID.class), eq(token.getId()))).thenReturn(List.of(another));

        assertThat(store.campaignOf(Kinds.TOKEN, token.getId())).isEqualTo(another);
    }

    @Test
    void aCharacterMadeAfterTheCharactersWereReadIsLookedForInTheDatabaseOnceItsCampaignIsForgotten() {
        assertThat(store.campaignOfCharacter(UUID.randomUUID())).isNull(); // the characters are read: none
        store.replace(campaign, before, after, changes);
        assertThat(store.campaignOfCharacter(token.getCharacterId())).isEqualTo(campaign);
        store.deleted(campaign);
        when(jdbc.queryForList(anyString(), eq(UUID.class), eq(token.getCharacterId()), eq(token.getCharacterId())))
                .thenReturn(List.of(campaign));

        assertThat(store.campaignOfCharacter(token.getCharacterId())).isEqualTo(campaign);
    }

    /** Until it waits for the read (or, wrongly, is done without waiting). */
    private static void awaitWaitingOrDone(Thread committer) {
        Waits.until("the commit to wait for the read", () -> committer.getState() == Thread.State.WAITING
                || committer.getState() == Thread.State.TERMINATED);
    }
}
