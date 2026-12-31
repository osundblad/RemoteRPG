package se.eris.rrpg.remoterpg;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectDto;
import se.eris.rrpg.remoterpg.dto.GeneratorProjectRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.ArchiveService;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.GeneratorService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.CampaignLoader;
import se.eris.rrpg.remoterpg.store.CampaignOrder;
import se.eris.rrpg.remoterpg.store.CampaignStore;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import javax.sql.DataSource;
import java.time.Duration;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

/**
 * Who waits for a campaign's turn has no connection to the database meanwhile: there are few of those, and whoever has
 * the turn needs one to be done with it. Changing tables, which are no
 * campaign's, waits for no turn at all.
 */
@Tag(TestTags.SPRING)
@Tag(TestTags.DOCKER)
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
class TurnWithoutAConnectionTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    AccountDeletion deletion;
    @Autowired
    GeneratorService generator;
    @Autowired
    AppUserRepository users;
    @Autowired
    Users accounts;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    CampaignOrder order;
    @Autowired
    PlayState state;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    DataSource dataSource;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    ArchiveService archives;
    @Autowired
    UserAccess access;

    private UUID user;
    private SessionInfo first;
    private SessionInfo second;

    @BeforeEach
    void setUp() {
        AppUser made = new AppUser(null, null, "Olle " + UniqueIds.next());
        made.setStatus(UserStatus.APPROVED);
        user = users.save(made).getId();
        first = sessions.create(new CreateSessionRequest("The River", null), user);
        second = sessions.create(new CreateSessionRequest("The Cave", null), user);
    }

    /** Does the work while somebody else has the campaign's turn, which it has to wait for, without a connection. */
    private void waitsWithoutAConnection(UUID campaign, Runnable work) throws Exception {
        waitsWithoutAConnection(campaign, work, () -> {
        });
    }

    /** The same, with something else done while the work waits. */
    private void waitsWithoutAConnection(UUID campaign, Runnable work, Runnable meanwhile) throws Exception {
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread worker = new Thread(work);
        worker.setUncaughtExceptionHandler((_, thrown) -> failure.set(thrown));
        order.lock(campaign);
        try {
            worker.start();
            await().atMost(Duration.ofSeconds(10)).until(() -> waitsForATurn(worker) || !worker.isAlive());
            assertThat(failure.get()).isNull();
            assertThat(worker.isAlive()).as("waits for the turn").isTrue();
            await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(
                    pool.getHikariPoolMXBean().getActiveConnections()).as("connections in use").isZero());
            meanwhile.run();
            assertThat(waitsForATurn(worker)).as("still waits").isTrue();
        } finally {
            order.unlock(campaign);
        }
        worker.join(Duration.ofSeconds(10));
        assertThat(worker.isAlive()).as("done once it had the turn").isFalse();
        assertThat(failure.get()).isNull();
    }

    private static boolean waitsForATurn(Thread worker) {
        return worker.getState() == Thread.State.WAITING && Arrays.stream(worker.getStackTrace())
                .anyMatch(frame -> frame.getClassName().equals(CampaignOrder.class.getName()));
    }

    /** In the second campaign of the user's too, after the first had its turn. */
    @Test
    void aNewDisplayName() throws Exception {
        for (SessionInfo campaign : new SessionInfo[] {first, second}) {
            String name = "Olof " + UniqueIds.next();
            accounts.setDisplayName(new Users.Actor(null, user), user, name);
            waitsWithoutAConnection(campaign.sessionId(), () -> members.renameMember(user, _ -> {
            }));
            for (SessionInfo each : new SessionInfo[] {first, second}) {
                assertThat(participants.findBySessionIdAndUserId(each.sessionId(), user).orElseThrow()
                        .getDisplayName()).isEqualTo(name);
            }
        }
    }

    /** A rename that waits for a campaign's turn while the account is renamed once more gives it the later name. */
    @Test
    void aNewerDisplayNameSavedWhileARenameWaits() throws Exception {
        Users.Actor self = new Users.Actor(null, user);
        for (SessionInfo campaign : new SessionInfo[] {first, second}) {
            String newer = "Olga " + UniqueIds.next();
            accounts.setDisplayName(self, user, "Olof " + UniqueIds.next());

            waitsWithoutAConnection(campaign.sessionId(), () -> members.renameMember(user, _ -> {
            }), () -> accounts.setDisplayName(self, user, newer));

            // The other campaign may have had its turn before, with the name of then
            assertThat(participants.findBySessionIdAndUserId(campaign.sessionId(), user).orElseThrow()
                    .getDisplayName()).isEqualTo(newer);
        }
    }

    @Test
    void joining() throws Exception {
        waitsWithoutAConnection(first.sessionId(),
                () -> members.join(new JoinSessionRequest(first.joinCode(), "Bob", null), null));

        assertThat(participants.findBySessionIdOrderByCreatedAt(first.sessionId())).hasSize(2);
    }

    /**
     * Who opens an invitation, joins, or goes into a campaign of theirs while somebody else reads it into memory waits
     * for that one, who needs a connection for it, without one.
     */
    @ParameterizedTest
    @EnumSource
    void aCampaignThatIsBeingRead(Asked asked) throws Exception {
        StoreProbe.awaitIds(state);
        StoreProbe.forget(state, first.sessionId());
        HikariDataSource pool = dataSource.unwrap(HikariDataSource.class);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread reader = new Thread(() -> state.committed(first.sessionId()));
        Thread asker = new Thread(() -> ask(asked));
        reader.setUncaughtExceptionHandler((_, thrown) -> failure.set(thrown));
        asker.setUncaughtExceptionHandler((_, thrown) -> failure.set(thrown));

        new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            jdbc.execute("lock table stroke in access exclusive mode"); // the reader gets no further than this table
            reader.start();
            await().atMost(Duration.ofSeconds(10)).until(() -> isIn(reader, CampaignLoader.class));
            asker.start();
            await().atMost(Duration.ofSeconds(10)).until(() -> asker.getState() == Thread.State.WAITING
                    && isIn(asker, CampaignStore.class));
            await().atMost(Duration.ofSeconds(3)).untilAsserted(() -> assertThat(
                    pool.getHikariPoolMXBean().getActiveConnections())
                    .as("connections in use: the lock's and the reader's").isEqualTo(2));
        });

        reader.join(Duration.ofSeconds(10));
        asker.join(Duration.ofSeconds(10));
        assertThat(asker.isAlive()).as("done once the campaign was read").isFalse();
        assertThat(failure.get()).isNull();
    }

    /** What needs a campaign that may not be in memory. */
    enum Asked {
        INVITATION, JOIN, OWN_PLACE, LOGIN, LOGIN_CHECK_IN_A_TRANSACTION, OWNER, EXPORT_NAME
    }

    private void ask(Asked asked) {
        switch (asked) {
            case INVITATION -> assertThat(members.invite(first.joinCode()).sessionName()).isEqualTo("The River");
            case JOIN -> members.join(new JoinSessionRequest(first.joinCode(), "Bob", null), null);
            case OWN_PLACE -> assertThat(members.ownParticipant(user, first.participantId()).sessionId())
                    .isEqualTo(first.sessionId());
            case LOGIN -> assertThat(sessions.me(new ParticipantPrincipal(first.participantId(), first.sessionId(),
                    Role.GM)).sessionName()).isEqualTo("The River");
            // As a change to the image library checks it once it has its turn
            case LOGIN_CHECK_IN_A_TRANSACTION -> assertThat(state.aside(() -> access.activeParticipant(
                    login(first), new UserAccess.KeptWith(user, 0)))).isPresent();
            case OWNER -> assertThat(sessions.ownerOf(first.sessionId())).isEqualTo(user);
            case EXPORT_NAME -> assertThat(archives.exportName(first.sessionId())).isEqualTo("The River");
        }
    }

    private static boolean isIn(Thread worker, Class<?> code) {
        return Arrays.stream(worker.getStackTrace()).anyMatch(frame -> frame.getClassName().equals(code.getName()));
    }

    @Test
    void deletingAnAccount() throws Exception {
        waitsWithoutAConnection(first.sessionId(), () -> deletion.delete(new Users.Actor(Users.ServerRole.USER, user), user,
                true, SharedCampaigns.DELETE, _ -> {
                }, _ -> {
                }, _ -> {
                }, _ -> {
                }));

        assertThat(users.findById(user)).isEmpty();
        assertThat(campaigns.findById(first.sessionId())).isEmpty();
    }

    /** A table project says who changed it last, by their name in the campaign: that needs no turn of it. */
    @Test
    void tablesAreChangedWhileTheCampaignIsBusy() throws Exception {
        ParticipantPrincipal gm = new ParticipantPrincipal(first.participantId(), first.sessionId(), Role.GM);
        String owner = GeneratorOwner.ofUser(user);
        AtomicReference<GeneratorProjectDto> changed = new AtomicReference<>();
        AtomicReference<Throwable> failure = new AtomicReference<>();
        Thread worker = new Thread(() -> {
            UUID project = generator.create(gm, owner, new GeneratorProjectRequest("Loot", null, false)).id();
            changed.set(generator.update(gm, owner, project, new GeneratorProjectRequest("Treasure", null, false)));
        });
        worker.setUncaughtExceptionHandler((_, thrown) -> failure.set(thrown));
        order.lock(first.sessionId());
        try {
            worker.start();
            worker.join(Duration.ofSeconds(5));
            assertThat(worker.isAlive()).as("waits for the turn").isFalse();
        } finally {
            order.unlock(first.sessionId());
        }

        assertThat(failure.get()).isNull();
        assertThat(changed.get().name()).isEqualTo("Treasure");
        assertThat(changed.get().ownerName()).isEqualTo(users.findById(user).orElseThrow().getDisplayName());
    }

    /** Whoever has one campaign's turn does not wait for another's: refused at once. */
    @Test
    void oneCampaignsTurnAtATime() {
        order.lock(first.sessionId());
        try {
            assertThatThrownBy(() -> state.inCampaignTurn(second.sessionId(), () -> true, _ -> {
            })).isInstanceOf(IllegalStateException.class);
            state.inCampaignTurn(first.sessionId(), () -> true, _ -> {
            });
        } finally {
            order.unlock(first.sessionId());
        }
    }

    /** Whatever asks the database first in no transaction, and it may ask again afterwards. */
    @Test
    void anythingInNoTransactionThatHasAskedTheDatabase() throws Exception {
        TransactionTemplate none = new TransactionTemplate(transactions);
        none.setPropagationBehavior(TransactionDefinition.PROPAGATION_NOT_SUPPORTED);

        waitsWithoutAConnection(first.sessionId(), () -> none.executeWithoutResult(_ -> {
            assertThat(campaigns.existsByJoinCode(first.joinCode())).isTrue();
            state.inCampaignTurn(first.sessionId(), () -> true, _ -> {
            });
            assertThat(campaigns.existsByJoinCode(second.joinCode())).isTrue();
        }));
    }

    private static ParticipantPrincipal login(SessionInfo place) {
        return new ParticipantPrincipal(place.participantId(), place.sessionId(), place.role());
    }
}
