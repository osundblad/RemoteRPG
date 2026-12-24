package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A campaign goes on when something in it cannot be written: what is written as it commits (a member, a map, a setting)
 * is, with everything else that waited, and what the database refuses, or another transaction has, waits by itself.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "rrpg.store.flush-delay=1h")
class RefusedChangesTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    MapService maps;
    @Autowired
    TokenRepository tokens;
    @Autowired
    PlayState state;
    @Autowired
    DelayedWrites delayed;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    DataSource dataSource;
    @Autowired
    PlatformTransactionManager transactions;
    @Autowired
    AppUserRepository users;
    @Autowired
    AccountDeletion accounts;

    TestCampaign campaign;
    UUID sessionId;
    UUID orc;
    UUID troll;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Goes on", "Alice");
        sessionId = campaign.sessionId();
        orc = npc("Orc");
        troll = npc("Troll");
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
    }

    /** With what of it could not be written. */
    @AfterEach
    void deleteTheCampaign() {
        if (sessions.exists(sessionId)) {
            sessions.deleteCampaign(sessionId);
        }
    }

    private UUID npc(String name) {
        return tokenCommands.addToken(campaign.gm(), sessionId, campaign.mapId(), Dtos.addToken(TokenType.NPC, name,
                null, 35, 35, "#00ff00", null, null)).token().id();
    }

    /** Puts the orc in a state the campaign does not have, which its foreign key refuses. */
    private void refuseTheOrc() {
        new TransactionTemplate(transactions).executeWithoutResult(_ -> token(orc).getStates()
                .add(new TokenState(UUID.randomUUID(), 1)));
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();
    }

    private Token token(UUID id) {
        return tokens.findBySessionId(sessionId).stream().filter(t -> t.getId().equals(id)).findFirst().orElseThrow();
    }

    private void move(UUID token, double x) {
        tokenCommands.moveToken(campaign.gm(), sessionId, campaign.mapId(), new MoveTokenCommand(token, x, 35, null,
                true));
    }

    private double x(UUID token) {
        return jdbc.queryForObject("select x from token where id = ?", Double.class, token);
    }

    private int count(String table) {
        return jdbc.queryForObject("select count(*) from " + table + " where session_id = ?", Integer.class, sessionId);
    }

    @Test
    void membersMapsAndSettingsAreStillWritten() {
        refuseTheOrc();

        campaign.join(members, "Bob");
        maps.addMap(campaign.gm(), sessionId, new AddMapCommand("Cellar"));
        String code = sessions.newJoinCode(campaign.gm(), sessionId);
        maps.setRevealed(campaign.gm(), sessionId, campaign.mapId(), new RevealMapCommand(false));
        assertThat(count("participant")).isEqualTo(3);
        members.leave(new Memberships.Member(campaign.player().participantId(), sessionId, Role.PLAYER, null, "Alice"),
                _ -> { });

        assertThat(count("participant")).isEqualTo(2);
        assertThat(count("game_map")).isEqualTo(2);
        assertThat(jdbc.queryForObject("select join_code from game_session where id = ?", String.class, sessionId))
                .isEqualTo(code);
        assertThat(jdbc.queryForObject("select revealed from game_map where id = ?", Boolean.class, campaign.mapId()))
                .isFalse();
        assertThat(delayed.unwritten()).as("the orc").isEqualTo(1);
    }

    /** A user's account is deleted only when the database has nothing of theirs left. */
    @Test
    void whoseCampaignItIsAndWhoIsInItIsKnownInTheDatabaseAtOnce() {
        AppUser owner = user("Olga");
        AppUser member = user("Mats");
        refuseTheOrc();

        members.join(new JoinSessionRequest(campaign.joinCode(), null, null), member.getId());
        sessions.setOwner(sessionId, owner.getId());

        assertThat(hasAnythingLeft(member)).isTrue();
        assertThat(jdbc.queryForObject("select owner_user_id from game_session where id = ?", UUID.class, sessionId))
                .isEqualTo(owner.getId());
        delete(member);
        assertThat(users.findById(member.getId())).isEmpty();
        assertThat(count("participant")).as("Alice and the two game masters").isEqualTo(3);
        delete(owner);
        assertThat(users.findById(owner.getId())).isEmpty();
        assertThat(sessions.exists(sessionId)).as("deleted with its owner's account").isFalse();
    }

    private AppUser user(String name) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(UserStatus.APPROVED);
        return users.save(user);
    }

    private boolean hasAnythingLeft(AppUser user) {
        return users.hasAnythingLeft(user.getId(), GeneratorOwner.ofUser(user.getId()));
    }

    private void delete(AppUser user) {
        accounts.delete(new Users.Actor(Users.ServerRole.USER, user.getId()), user.getId(), true, _ -> { }, _ -> { },
                _ -> { }, _ -> { });
    }

    @Test
    void whatElseWaitedIsWrittenWithThem() {
        refuseTheOrc();
        move(troll, 140);

        sessions.rename(campaign.gm(), sessionId, "Renamed");

        assertThat(x(troll)).isEqualTo(140);
        assertThat(delayed.unwritten()).as("the orc").isEqualTo(1);
    }

    @Test
    void onceItCanBeWrittenItIs() {
        refuseTheOrc();
        sessions.rename(campaign.gm(), sessionId, "Renamed");
        new TransactionTemplate(transactions).executeWithoutResult(_ -> token(orc).getStates().clear());
        move(orc, 140);

        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();

        assertThat(x(orc)).isEqualTo(140);
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void theCampaignIsDeletedForGood() {
        refuseTheOrc();

        sessions.deleteCampaign(sessionId);

        assertThat(jdbc.queryForObject("select count(*) from game_session where id = ?", Integer.class, sessionId))
                .isZero();
        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void aSettingIsWrittenWhileAnotherTransactionHasATokenThatWaits() throws SQLException {
        move(orc, 140);
        try (Connection other = dataSource.getConnection()) {
            other.setAutoCommit(false);
            try (PreparedStatement lock = other.prepareStatement("select 1 from token where id = ? for update")) {
                lock.setObject(1, orc);
                lock.executeQuery();

                sessions.rename(campaign.gm(), sessionId, "Renamed");
            } finally {
                other.rollback();
            }
        }

        assertThat(jdbc.queryForObject("select name from game_session where id = ?", String.class, sessionId))
                .isEqualTo("Renamed");
        assertThat(delayed.hasUnwritten(sessionId)).isTrue();
        assertThat(StoreProbe.writeNow(state, sessionId)).isTrue();
        assertThat(x(orc)).isEqualTo(140);
    }
}
