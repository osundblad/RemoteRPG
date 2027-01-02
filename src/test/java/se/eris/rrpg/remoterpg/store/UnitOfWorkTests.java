package se.eris.rrpg.remoterpg.store;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.EntityManagerHolder;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronizationManager;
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

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeast;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A transaction's unit of work: it changes copies, compares them with what is committed when it commits, and hands its
 * changes on to be written later, unless one of them is written at once: then it writes them all before the commit,
 * with what waited of the campaign. A rollback leaves everything as it was. It holds its campaign's turn while it
 * lasts, and changes one campaign only.
 */
class UnitOfWorkTests {

    private final CampaignLoader loader = mock(CampaignLoader.class);
    private final RowWriter writer = mock(RowWriter.class);
    private final CampaignOrder order = new CampaignOrder();
    private final FakeTransactions transactions = new FakeTransactions();
    private final CampaignStore store = new CampaignStore(loader, mock(JdbcTemplate.class), System::currentTimeMillis,
            Runnable::run);
    /** What waits is never due here: it is written only by a commit that takes it along. */
    private final DelayedWrites delayed = spy(new DelayedWrites(writer, transactions, store, order,
            new StoreProperties(Duration.ofHours(1), null, null, null, null), System::currentTimeMillis));
    private final EntityManagerFactory entityManagers = mock(EntityManagerFactory.class);
    private final PlayState state = new PlayState(store, order, writer, delayed, entityManagers,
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

        /** In a campaign's turn, another is read as committed, first too, and only the one of the turn is changed. */
        @Test
        void theCampaignOfTheTurnIsTheOneChanged() {
            order.lock(other.getId());
            try {
                transactions.inTransaction(() -> {
                    assertThat(state.find(Kinds.TOKEN, campaign.getId(), token.getId())).isPresent();
                    assertThat(order.remembered()).as("turns taken").isOne();
                    state.find(Kinds.GAME_SESSION, other.getId(), other.getId()).orElseThrow().setName("Renamed");
                });
                assertThatThrownBy(() -> transactions.inTransaction(() -> state.delete(Kinds.TOKEN, campaign.getId(),
                        token.getId()))).isInstanceOf(IllegalStateException.class);
            } finally {
                order.unlock(other.getId());
            }
            assertThat(state.find(Kinds.GAME_SESSION, other.getId(), other.getId()).orElseThrow().getName())
                    .isEqualTo("Renamed");
            assertThat(committedToken().getX()).isEqualTo(10);
            assertThat(order.remembered()).isZero();
        }

        /** With what was worked out of it, which costs as much as the campaign is large. */
        @Test
        void theCampaignAsTheUnitChangedItIsTheSameUntilItChangesItAgain() {
            Set<Kind<?>> kinds = Set.of(Kinds.TOKEN);
            transactions.inTransaction(() -> {
                Token found = state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow();
                found.setX(99);
                CampaignRows moved = state.current(campaign.getId(), kinds);
                assertThat(state.current(campaign.getId(), kinds)).isSameAs(moved);

                found.getStates().add(new TokenState(UUID.randomUUID(), 3)); // in place
                CampaignRows inAState = state.current(campaign.getId(), kinds);
                assertThat(inAState.get(Kinds.TOKEN, token.getId())).isEqualTo(Kinds.TOKEN.toStored().apply(found));
                found.getStates().getFirst().setTurnsLeft(2);
                assertThat(state.current(campaign.getId(), kinds).get(Kinds.TOKEN, token.getId()))
                        .isEqualTo(Kinds.TOKEN.toStored().apply(found));

                state.delete(Kinds.TOKEN, campaign.getId(), token.getId());
                assertThat(state.current(campaign.getId(), kinds).get(Kinds.TOKEN, token.getId())).isNull();
            });
        }

        @Test
        void aChangeOfAnotherKindLeavesTheCampaignAsItIsForAReaderWithoutIt() {
            transactions.inTransaction(() -> {
                state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow().setX(99);
                assertThat(state.current(campaign.getId(), Set.of(Kinds.CHARACTER_SHEET)))
                        .isSameAs(state.committed(campaign.getId()));
                assertThat(state.current(campaign.getId(), Set.of(Kinds.TOKEN)))
                        .isNotSameAs(state.committed(campaign.getId()));
            });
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
        void whatPlayChangesWaitsToBeWritten_eachThingOnce() {
            transactions.inTransaction(() -> {
                Token found = state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow();
                found.setX(30); // not saved: still written, as it changed
                found.setY(40);
                state.find(Kinds.GAME_MAP, campaign.getId(), map.getId()).orElseThrow().setTurn(3);
                GameSession played = state.find(Kinds.GAME_SESSION, campaign.getId(), campaign.getId()).orElseThrow();
                played.setTime(played.getTime().withWaiting(map.getId(), 60));
                state.find(Kinds.WALL, campaign.getId(), wall.getId()).orElseThrow(); // read, not changed
            });

            verify(writer, never()).write(any(), any(), anyBoolean());
            List<Change> later = handedOn();
            assertThat(later).extracting(Change::kind, Change::id).containsExactlyInAnyOrder(
                    tuple(Kinds.TOKEN, token.getId()), tuple(Kinds.GAME_MAP, map.getId()),
                    tuple(Kinds.GAME_SESSION, campaign.getId()));
            assertThat(later).filteredOn(change -> change.kind() == Kinds.TOKEN).singleElement()
                    .matches(change -> !change.childrenChanged(), "only where it stands");
            assertThat(committedToken().getX()).isEqualTo(30);
            assertThat(delayed.unwritten()).isEqualTo(3);
        }

        @Test
        void aCommitWithAChangeWrittenAtOnceWritesAllItsChanges_andWhatWaited_eachThingOnce() {
            transactions.inTransaction(() -> {
                committedToken().setX(30);
                state.find(Kinds.GAME_MAP, campaign.getId(), map.getId()).orElseThrow().setTurn(3);
            });
            Participant joined = new Participant(campaign.getId(), "Player", Role.PLAYER);

            transactions.inTransaction(() -> {
                state.save(Kinds.PARTICIPANT, joined);
                committedToken().setX(60); // newer than what waited
                state.find(Kinds.WALL, campaign.getId(), wall.getId()).orElseThrow().setX2(50);
                verify(writer, never()).write(any(), any(), anyBoolean());
            });

            List<Change> written = writtenAtOnce();
            assertThat(written).extracting(Change::kind, Change::id).containsExactlyInAnyOrder(
                    tuple(Kinds.TOKEN, token.getId()), tuple(Kinds.GAME_MAP, map.getId()),
                    tuple(Kinds.PARTICIPANT, joined.getId()), tuple(Kinds.WALL, wall.getId()));
            assertThat(written).filteredOn(change -> change.kind() == Kinds.TOKEN).singleElement()
                    .matches(change -> change.now().equals(Kinds.TOKEN.toStored().apply(committedToken())), "as it is");
            verify(writer).write(any(), argThat(own -> own.size() == 1), eq(true)); // the member; the rest may wait
            verify(writer).writeOrLeave(any(), any());
            verify(delayed, times(1)).changed(any(), any()); // the first commit's only
            assertThat(delayed.unwritten()).isZero();
        }

        @Test
        void aCommitWithAChangeWrittenAtOnceSendsTheLogsStatementsThatWaitedFirst_andTheyWaitAgainWhenItFails() {
            LaterWrite line = LaterWrite.of("insert into fight_log_line (fight_id, round) values (?, ?)", null, 1);
            delayed.later(campaign.getId(), line);
            doThrow(new IllegalStateException("database down")).when(writer).write(any(), any(), anyBoolean());

            assertThatThrownBy(() -> transactions.inTransaction(() -> state.save(Kinds.PARTICIPANT,
                    new Participant(campaign.getId(), "Player", Role.PLAYER))))
                    .isInstanceOf(IllegalStateException.class);
            assertThat(delayed.unwritten()).as("the line waits again").isEqualTo(1);

            doReturn(List.of()).when(writer).write(any(), any(), anyBoolean());
            transactions.inTransaction(() -> state.save(Kinds.PARTICIPANT,
                    new Participant(campaign.getId(), "Player", Role.PLAYER)));

            InOrder order = inOrder(writer);
            order.verify(writer).sendOrLeave(List.of(line));
            order.verify(writer).write(eq(campaign.getId()), any(), eq(true));
            verify(writer, times(2)).sendOrLeave(List.of(line));
            assertThat(delayed.unwritten()).isZero();
        }

        @ParameterizedTest(name = "{0}")
        @ValueSource(strings = {"name", "joinCode", "ownerUserId", "trashedAt"})
        void aChangeToWhatTheDatabaseChecksOrFindsACampaignByIsWrittenAtOnce(String changed) {
            transactions.inTransaction(() -> {
                GameSession found = state.find(Kinds.GAME_SESSION, campaign.getId(), campaign.getId()).orElseThrow();
                switch (changed) {
                    case "name" -> found.setName("Renamed");
                    case "joinCode" -> found.setJoinCode("JOIN9");
                    case "ownerUserId" -> found.setOwnerUserId(UUID.randomUUID());
                    default -> found.setTrashedAt(Instant.parse("2026-12-24T10:00:00Z"));
                }
            });

            assertThat(writtenAtOnce()).extracting(Change::kind).containsExactly(Kinds.GAME_SESSION);
            verify(delayed, never()).changed(any(), any());
        }

        /** Whoever writes the campaign's changes then may need a row this commit writes, and would wait for it. */
        @ParameterizedTest(name = "deleting the campaign: {0}")
        @ValueSource(booleans = {false, true})
        void theCampaignsWritingIsTakenBeforeTheCommitWritesAnything(boolean deleting) {
            EntityManager jpa = mock(EntityManager.class);
            TransactionSynchronizationManager.bindResource(entityManagers, new EntityManagerHolder(jpa));
            try {
                transactions.inTransaction(() -> {
                    if (deleting) {
                        state.delete(Kinds.GAME_SESSION, campaign.getId(), campaign.getId());
                    } else {
                        state.save(Kinds.PARTICIPANT, new Participant(campaign.getId(), "Player", Role.PLAYER));
                    }
                });
            } finally {
                TransactionSynchronizationManager.unbindResource(entityManagers);
            }

            InOrder inOrder = inOrder(delayed, jpa, writer);
            inOrder.verify(delayed).startCommit(campaign.getId());
            if (deleting) {
                inOrder.verify(writer).waitBrieflyForLocks();
            }
            inOrder.verify(jpa).flush();
            inOrder.verify(writer).write(eq(campaign.getId()), any(), eq(true));
        }

        @Test
        void aCommitAskedToWriteEverythingDoes_withoutAChangeThatIsWrittenAtOnce() {
            delayed.later(campaign.getId(), LaterWrite.of("update fight set ended_at = now()"));
            transactions.inTransaction(() -> {
                state.writeAtCommit(campaign.getId());
                Token mine = state.find(Kinds.TOKEN, campaign.getId(), token.getId()).orElseThrow();
                mine.setX(77);
            });

            verify(writer).writeOrLeave(eq(campaign.getId()), any());
            assertThat(delayed.unwritten()).isZero();
            assertThat(state.find(Kinds.TOKEN, campaign.getId(), token.getId())).get().extracting(Token::getX)
                    .isEqualTo(77.0);

            delayed.later(campaign.getId(), LaterWrite.of("update fight set ended_at = now()"));
            transactions.inTransaction(() -> state.writeAtCommit(campaign.getId()));
            assertThat(delayed.unwritten()).as("nor with any change at all").isZero();

            assertThatThrownBy(() -> state.writeAtCommit(campaign.getId())).isInstanceOf(IllegalStateException.class);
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
        void whenWritingBeforeTheCommitFails_theTransactionRollsBackAndNothingChanges_andWhatWaitedWaitsAgain() {
            transactions.inTransaction(() -> committedToken().setX(30));
            doThrow(new IllegalStateException("database")).when(writer).write(any(), any(), anyBoolean());

            assertThatThrownBy(() -> transactions.inTransaction(() -> {
                state.find(Kinds.GAME_SESSION, campaign.getId(), campaign.getId()).orElseThrow().setName("Renamed");
                committedToken().setX(66);
            })).hasMessage("database");

            assertThat(state.find(Kinds.GAME_SESSION, campaign.getId(), campaign.getId()).orElseThrow().getName())
                    .isEqualTo("Campaign");
            assertThat(committedToken().getX()).isEqualTo(30);
            verify(delayed, times(1)).changed(any(), any());
            assertThat(delayed.unwritten()).as("the move that waited").isEqualTo(1);
            assertThat(delayed.hasUnwritten(campaign.getId())).isTrue();
        }

        @Test
        void aCommitThatWroteWhatWaitedLetsTheCampaignsLaterChangesBeWritten() {
            transactions.inTransaction(() -> state.save(Kinds.PARTICIPANT,
                    new Participant(campaign.getId(), "Player", Role.PLAYER)));
            transactions.inTransaction(() -> committedToken().setX(30));

            assertThat(delayed.writeNow(campaign.getId())).isTrue();

            verify(writer).write(eq(campaign.getId()), any(), eq(false));
            assertThat(delayed.unwritten()).isZero();
        }

        @Test
        void withoutATransactionAChangeCommitsAtOnce() {
            Token found = committedToken();
            found.setLabel("Renamed");
            state.save(Kinds.TOKEN, found);
            assertThat(committedToken().getLabel()).isEqualTo("Renamed");
            assertThat(transactions.commits).hasValue(1);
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
            CampaignStore refusing = spy(new CampaignStore(loader, mock(JdbcTemplate.class),
                    System::currentTimeMillis, Runnable::run));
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
            assertThat(writtenAtOnce()).extracting(Change::id)
                    .containsExactlyInAnyOrder(map.getId(), token.getId(), wall.getId());
            assertThat(writtenAtOnce()).allMatch(change -> change.now() == null);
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
            assertThat(writtenAtOnce()).filteredOn(change -> change.kind() == Kinds.TOKEN).singleElement()
                    .matches(Change::childrenChanged, "its states are written again");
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

    /** What the last commit wrote: what it had to, and the rest with it. */
    @SuppressWarnings("unchecked")
    private List<Change> writtenAtOnce() {
        ArgumentCaptor<Collection<Change>> captor = ArgumentCaptor.forClass(Collection.class);
        verify(writer, atLeastOnce()).write(any(), captor.capture(), eq(true));
        List<Change> written = new ArrayList<>(captor.getValue());
        ArgumentCaptor<Collection<Change>> rest = ArgumentCaptor.forClass(Collection.class);
        verify(writer, atLeast(0)).writeOrLeave(any(), rest.capture());
        rest.getAllValues().stream().skip(Math.max(0, rest.getAllValues().size() - 1)).forEach(written::addAll);
        return written;
    }

    @SuppressWarnings("unchecked")
    private List<Change> handedOn() {
        ArgumentCaptor<List<Change>> captor = ArgumentCaptor.forClass(List.class);
        verify(delayed, atLeastOnce()).changed(eq(campaign.getId()), captor.capture());
        return captor.getValue();
    }
}
