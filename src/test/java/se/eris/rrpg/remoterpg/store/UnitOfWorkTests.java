package se.eris.rrpg.remoterpg.store;

import jakarta.persistence.EntityManagerFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A transaction's unit of work: it changes copies, compares them with what is committed when it commits, writes what
 * is written at once before the commit and hands the rest on after it; a rollback leaves everything as it was. It holds
 * its campaign's turn while it lasts, and changes one campaign only.
 */
class UnitOfWorkTests {

    private final CampaignLoader loader = mock(CampaignLoader.class);
    private final RowWriter writer = mock(RowWriter.class);
    private final DelayedWrites delayed = mock(DelayedWrites.class);
    private final CampaignOrder order = new CampaignOrder();
    private final FakeTransactions transactions = new FakeTransactions();
    private final CampaignStore store = new CampaignStore(loader, mock(JdbcTemplate.class));
    private final PlayState state = new PlayState(store, order, writer, delayed, mock(EntityManagerFactory.class),
            transactions, mock(JdbcTemplate.class));

    private final GameSession campaign = new GameSession("Campaign", "JOIN1");
    private final GameMap map = new GameMap(campaign.getId(), "Map", 0, true);
    private final Participant gm = new Participant(campaign.getId(), "GM", Role.GM);
    private final CampaignState prone = new CampaignState(campaign.getId(), "Prone", "prone", false, true, 0);
    private final Token token = new Token(campaign.getId(), map.getId(), TokenType.PC, "Hero", 10, 20, "#fff",
            gm.getId(), null);
    private final Wall wall = new Wall(campaign.getId(), map.getId(), 0, 0, 10, 0, WallKind.WALL);
    private final GameSession other = new GameSession("Other", "JOIN2");

    @BeforeEach
    void campaigns() {
        token.getStates().add(new TokenState(prone.getId(), null));
        when(loader.load(campaign.getId())).thenReturn(rows(campaign.getId(),
                Map.of(Kinds.GAME_SESSION, List.of(campaign), Kinds.GAME_MAP, List.of(map),
                        Kinds.PARTICIPANT, List.of(gm), Kinds.CAMPAIGN_STATE, List.of(prone),
                        Kinds.TOKEN, List.of(token), Kinds.WALL, List.of(wall))));
        when(loader.load(other.getId())).thenReturn(rows(other.getId(),
                Map.of(Kinds.GAME_SESSION, List.of(other))));
    }

    /** A campaign as loaded, of these entities. */
    @SuppressWarnings({"unchecked", "rawtypes"})
    static CampaignRows rows(UUID campaignId, Map<Kind<?>, List<?>> entities) {
        Map<Kind<?>, List<Stored>> stored = new java.util.HashMap<>();
        entities.forEach((kind, list) -> stored.put(kind,
                list.stream().map(e -> ((Kind) kind).toStored().apply(e)).map(Stored.class::cast).toList()));
        return CampaignRows.of(campaignId, stored);
    }

    private Token committedToken() {
        return state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow();
    }

    @Nested
    class Reading {

        @Test
        void aUnitFindsTheSameCopyEachTime_andWhatItChangesIsNotCommittedBeforeItCommits() {
            transactions.inTransaction(() -> {
                Token found = state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow();
                assertThat(state.find(Kinds.TOKEN, token.getId())).containsSame(found);
                assertThat(found).isNotSameAs(token);
                found.setX(99);
                assertThat(state.committed(campaign.getId()).get(Kinds.TOKEN, token.getId()).row())
                        .isEqualTo(Kinds.TOKEN.toStored().apply(token).row());
                assertThat(state.current(campaign.getId()).get(Kinds.TOKEN, token.getId()))
                        .isEqualTo(Kinds.TOKEN.toStored().apply(found));
            });
            assertThat(committedToken().getX()).isEqualTo(99);
        }

        @Test
        void outsideATransactionEachReadIsAFreshCopy() {
            Token first = committedToken();
            first.setX(50);
            assertThat(committedToken().getX()).isEqualTo(10);
            assertThat(committedToken()).isNotSameAs(committedToken());
        }

        @Test
        void aMapsThingsAreFoundByMap_withWhatTheUnitAddedOrMovedAway() {
            GameMap second = new GameMap(campaign.getId(), "Second", 1, true);
            transactions.inTransaction(() -> {
                state.save(Kinds.GAME_MAP, second);
                Wall added = new Wall(campaign.getId(), map.getId(), 5, 5, 6, 6, WallKind.DOOR);
                state.save(Kinds.WALL, added);
                Token moved = state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow();
                moved.setMapId(second.getId());

                assertThat(state.findAll(Kinds.WALL, campaign.getId(), map.getId())).extracting(Wall::getId)
                        .containsExactlyInAnyOrder(wall.getId(), added.getId());
                assertThat(state.findAll(Kinds.TOKEN, campaign.getId(), map.getId())).isEmpty();
                assertThat(state.findAll(Kinds.TOKEN, campaign.getId(), second.getId())).containsExactly(moved);
                assertThat(state.campaignOf(Kinds.GAME_MAP, second.getId())).isEqualTo(campaign.getId());
            });
            assertThat(state.findAll(Kinds.TOKEN, campaign.getId(), second.getId())).hasSize(1);
            assertThat(state.committed(campaign.getId()).group(Kinds.TOKEN, map.getId())).isEmpty();
        }

        @Test
        void aCampaignThereIsNoneOfHasNothing() {
            UUID unknown = UUID.randomUUID();
            assertThat(state.find(Kinds.TOKEN, unknown, token.getId())).isEmpty();
            assertThat(state.findAll(Kinds.TOKEN, unknown, null)).isEmpty();
            assertThat(state.current(unknown)).isNull();
            assertThat(store.loaded()).doesNotContain(unknown);
        }
    }

    @Nested
    class Committing {

        @Test
        void whatChangedIsWritten_atOnceBeforeTheCommitOrAfterItLater_eachThingOnce() {
            transactions.inTransaction(() -> {
                Token found = state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow();
                found.setX(30); // not saved: still written, as it changed
                found.setY(40);
                GameMap changedMap = state.find(Kinds.GAME_MAP, campaign.getId(), map.getId()).orElseThrow();
                changedMap.setName("Renamed");
                state.find(Kinds.WALL, campaign.getId(), wall.getId()).orElseThrow(); // read, not changed

                verify(writer, never()).write(any(), any(), anyBoolean());
            });

            List<Change> immediate = writtenAtOnce();
            assertThat(immediate).extracting(Change::kind, Change::id)
                    .containsExactly(org.assertj.core.groups.Tuple.tuple(Kinds.GAME_MAP, map.getId()));
            List<Change> later = handedOn();
            assertThat(later).extracting(Change::kind, Change::id)
                    .containsExactly(org.assertj.core.groups.Tuple.tuple(Kinds.TOKEN, token.getId()));
            assertThat(later.getFirst().childrenChanged()).isFalse(); // only where it stands
            assertThat(committedToken().getX()).isEqualTo(30);
        }

        @Test
        void aUnitThatChangedNothingWritesNothing() {
            transactions.inTransaction(() -> state.find(Kinds.TOKEN, campaign.getId(), token.getId()));
            verify(writer, never()).write(any(), any(), anyBoolean());
            verify(delayed, never()).changed(any(), any());
        }

        @Test
        void aRollbackLeavesEverythingAsItWas() {
            transactions.rolledBack(() -> {
                committedToken().setX(77);
                state.delete(Kinds.WALL, campaign.getId(), wall.getId());
            });
            assertThat(committedToken().getX()).isEqualTo(10);
            assertThat(state.find(Kinds.WALL, campaign.getId(), wall.getId())).isPresent();
            verify(writer, never()).write(any(), any(), anyBoolean());
        }

        @Test
        void whenWritingBeforeTheCommitFails_theTransactionRollsBackAndNothingChanges() {
            doThrow(new IllegalStateException("database")).when(writer).write(any(), any(), anyBoolean());
            assertThatThrownBy(() -> transactions.inTransaction(() -> {
                state.find(Kinds.GAME_MAP, campaign.getId(), map.getId()).orElseThrow().setName("Renamed");
                committedToken().setX(66);
            })).hasMessage("database");
            assertThat(state.find(Kinds.GAME_MAP, campaign.getId(), map.getId()).orElseThrow().getName())
                    .isEqualTo("Map");
            assertThat(committedToken().getX()).isEqualTo(10);
            verify(delayed, never()).changed(any(), any());
        }

        @Test
        void withoutATransactionAChangeCommitsAtOnce() {
            Token found = committedToken();
            found.setLabel("Renamed");
            state.save(Kinds.TOKEN, found);
            assertThat(committedToken().getLabel()).isEqualTo("Renamed");
            assertThat(transactions.commits).isEqualTo(1);
        }

        @Test
        void aNewThingWithTheIdOfOneTheCampaignHasIsRefused() {
            Wall copy = state.find(Kinds.WALL, campaign.getId(), wall.getId()).orElseThrow();
            assertThatThrownBy(() -> transactions.inTransaction(() -> state.insert(Kinds.WALL, copy)))
                    .isInstanceOf(DuplicateKeyException.class);
            transactions.inTransaction(() -> {
                state.delete(Kinds.WALL, campaign.getId(), wall.getId());
                state.insert(Kinds.WALL, copy); // undone: back with its id
            });
            assertThat(state.find(Kinds.WALL, campaign.getId(), wall.getId())).isPresent();
        }

        @Test
        void aChangeCommittedUnderAnOpenTransactionMakesItFail_ratherThanBeingUndoneByIt() {
            // A transaction of its own within one that read the campaign, on the same thread: what the outer one
            // read is no longer what is committed, so writing it would undo the inner one's change.
            TransactionTemplate inner = new TransactionTemplate(transactions);
            inner.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            assertThatThrownBy(() -> transactions.inTransaction(() -> {
                Token outer = committedToken();
                inner.executeWithoutResult(_ -> committedToken().setLabel("Inner"));
                outer.setX(1);
            })).isInstanceOf(IllegalStateException.class).hasMessageContaining("changed under this transaction");
            assertThat(committedToken().getLabel()).isEqualTo("Inner");
            assertThat(committedToken().getX()).isEqualTo(10);
        }

        @Test
        void aNewCampaignIsMadeByItsCommit() {
            GameSession made = new GameSession("New", "JOIN3");
            GameMap madeMap = new GameMap(made.getId(), "First", 0, true);
            transactions.inTransaction(() -> {
                state.save(Kinds.GAME_SESSION, made);
                state.save(Kinds.GAME_MAP, madeMap);
            });
            assertThat(state.committed(made.getId()).get(Kinds.GAME_MAP, madeMap.getId())).isNotNull();
            assertThat(writtenAtOnce()).extracting(Change::kind)
                    .containsExactlyInAnyOrder(Kinds.GAME_SESSION, Kinds.GAME_MAP);
            assertThat(state.campaignOf(Kinds.GAME_MAP, madeMap.getId())).isEqualTo(made.getId());
        }

        @Test
        void whenMemoryCannotTakeACommit_whatIsWrittenLaterStillWaitsToBeWritten() {
            CampaignStore refusing = spy(new CampaignStore(loader, mock(JdbcTemplate.class)));
            doThrow(new IllegalStateException("changed under a commit")).when(refusing)
                    .replace(any(), any(), any(), any());
            PlayState refusingState = new PlayState(refusing, order, writer, delayed,
                    mock(EntityManagerFactory.class), transactions, mock(JdbcTemplate.class));

            Throwable thrown = catchThrowable(() -> transactions.inTransaction(() ->
                    refusingState.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow().setX(5)));

            assertThat(thrown).hasMessageContaining("changed under a commit");
            verify(delayed).changed(eq(campaign.getId()), any());
        }

        @Test
        void thingsOfACampaignThereIsNoneOfAreRefused() {
            Wall stray = new Wall(UUID.randomUUID(), map.getId(), 0, 0, 1, 1, WallKind.WALL);
            assertThatThrownBy(() -> transactions.inTransaction(() -> state.save(Kinds.WALL, stray)))
                    .isInstanceOf(IllegalStateException.class).hasMessageContaining("no campaign");
        }
    }

    @Nested
    class Cascading {

        @Test
        void aDeletedMapTakesItsThingsWithIt() {
            transactions.inTransaction(() -> {
                state.delete(Kinds.GAME_MAP, campaign.getId(), map.getId());
                assertThat(state.current(campaign.getId()).group(Kinds.TOKEN, map.getId())).isEmpty();
            });
            CampaignRows now = state.committed(campaign.getId());
            assertThat(now.count(Kinds.TOKEN)).isZero();
            assertThat(now.count(Kinds.WALL)).isZero();
            assertThat(handedOn()).extracting(Change::id).containsExactlyInAnyOrder(token.getId(), wall.getId());
            assertThat(handedOn()).allMatch(change -> change.now() == null);
        }

        @Test
        void aParticipantWhoLeavesNoLongerOwnsTokens_andADeletedStateLeavesThem() {
            transactions.inTransaction(() -> {
                state.delete(Kinds.PARTICIPANT, campaign.getId(), gm.getId());
                state.delete(Kinds.CAMPAIGN_STATE, campaign.getId(), prone.getId());
            });
            Token now = committedToken();
            assertThat(now.getOwnerParticipantId()).isNull();
            assertThat(now.getStates()).isEmpty();
            assertThat(handedOn().getFirst().childrenChanged()).isTrue();
        }

        @Test
        void aDeletedCampaignGoesFromMemory_andWhatWaitsOfItIsDropped() {
            state.find(Kinds.TOKEN, campaign.getId(), token.getId());
            transactions.inTransaction(() -> state.delete(Kinds.GAME_SESSION, campaign.getId(), campaign.getId()));
            assertThat(writtenAtOnce()).extracting(Change::kind, Change::now)
                    .containsExactly(org.assertj.core.groups.Tuple.tuple(Kinds.GAME_SESSION, null));
            verify(delayed).deleted(campaign.getId());
            assertThat(store.isLoaded(campaign.getId())).isFalse();
        }
    }

    @Nested
    class Turns {

        @Test
        void aUnitHoldsItsCampaignsTurnFromTheFirstReadUntilItEnds() throws Exception {
            transactions.inTransaction(() -> {
                state.find(Kinds.TOKEN, campaign.getId(), token.getId());
                assertThat(tryOnAnotherThread(campaign.getId())).isFalse();
                assertThat(tryOnAnotherThread(other.getId())).isTrue();
            });
            assertThat(tryOnAnotherThread(campaign.getId())).isTrue();
        }

        @Test
        void aUnitChangesOneCampaignOnly_andReadsOthersAsCommitted() {
            assertThatThrownBy(() -> transactions.inTransaction(() -> {
                committedToken().setX(1);
                assertThat(state.find(Kinds.GAME_SESSION, other.getId(), other.getId())).isPresent();
                GameSession renamed = state.find(Kinds.GAME_SESSION, other.getId(), other.getId()).orElseThrow();
                renamed.setName("Renamed");
                state.save(Kinds.GAME_SESSION, renamed);
            })).isInstanceOf(IllegalStateException.class).hasMessageContaining("changes campaign");
        }

        @Test
        void aReadOnlyUnitTakesNoTurn_andChangesNothing() {
            transactions.readOnly(() -> {
                Token found = committedToken();
                assertThat(tryOnAnotherThread(campaign.getId())).isTrue();
                found.setX(5);
                assertThatThrownBy(() -> state.save(Kinds.TOKEN, found)).isInstanceOf(IllegalStateException.class);
            });
            assertThat(committedToken().getX()).isEqualTo(10);
        }

        private boolean tryOnAnotherThread(UUID campaignId) {
            CompletableFuture<Boolean> free = new CompletableFuture<>();
            Thread.ofVirtual().start(() -> {
                boolean taken = order.tryLock(campaignId);
                if (taken) {
                    order.unlock(campaignId);
                }
                free.complete(taken);
            });
            try {
                return free.get(5, TimeUnit.SECONDS);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private List<Change> writtenAtOnce() {
        ArgumentCaptor<Collection<Change>> captor = ArgumentCaptor.forClass(Collection.class);
        verify(writer, org.mockito.Mockito.atLeastOnce()).write(any(), captor.capture(), eq(true));
        return new ArrayList<>(captor.getValue());
    }

    @SuppressWarnings("unchecked")
    private List<Change> handedOn() {
        ArgumentCaptor<List<Change>> captor = ArgumentCaptor.forClass(List.class);
        verify(delayed, org.mockito.Mockito.atLeastOnce()).changed(eq(campaign.getId()), captor.capture());
        return captor.getValue();
    }
}
