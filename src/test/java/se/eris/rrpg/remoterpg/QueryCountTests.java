package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.store.CampaignLoader;
import se.eris.rrpg.remoterpg.store.Kinds;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * How many statements common reads and writes cost: a campaign in memory is read with none, a campaign is loaded with
 * one per table whatever it holds, a new token is one insert, and the user signed in on a browser is read once.
 */
@Import({TestcontainersConfiguration.class, CountedSql.class})
@SpringBootTest
class QueryCountTests {

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TokenRepository tokens;
    @Autowired
    CampaignLoader loader;
    @Autowired
    CountedSql.Counter sql;
    @Autowired
    TransactionTemplate transaction;
    @Autowired
    JdbcIndexedSessionRepository httpSessions;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository appUsers;
    @Autowired
    UserAccess access;
    @Autowired
    GeneratorOwner owners;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Counted", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        for (int i = 0; i < 20; i++) {
            tokenCommands.addToken(gm, sessionId, mapId,
                    new AddTokenCommand(TokenType.NPC, "Goblin " + i, null, 10 * i, 10, "#00ff00", null, null));
        }
    }

    /** It would run at every full minute, and what it does be counted as the test's. */
    @Test
    void theCleanupOfExpiredSessionsIsOffWhereSqlIsCounted() {
        assertThat(httpSessions).extracting("taskScheduler").isNull();
    }

    @Test
    void aMapsTokensAreReadFromMemory() {
        sql.clear();

        List<Token> loaded = transaction.execute(_ -> tokens.findByMapIdOrderByCreatedAt(mapId));

        assertThat(loaded).hasSize(20);
        assertThat(sql.statements()).isEmpty();
    }

    @Test
    void aCampaignIsLoadedWithOneStatementPerTable_whateverItHolds() {
        int tables = Kinds.ALL.stream().mapToInt(kind -> 1 + kind.children().size()).sum();
        sql.clear();

        assertThat(loader.load(sessionId).count(Kinds.TOKEN)).isEqualTo(20);

        assertThat(sql.statements()).hasSize(tables);
    }

    @Test
    void savingANewTokenOnlyInsertsIt() {
        Token token = new Token(sessionId, mapId, TokenType.NPC, "Orc", 0, 0, "#ff0000", null, null);
        sql.clear();

        transaction.executeWithoutResult(_ -> tokens.save(token));

        // Just the insert: nothing read first, and no states, wounds or weapons to write.
        assertThat(sql.statements()).singleElement().asString().startsWith("insert into token ");
    }

    /** The admin page's list of campaigns: the same few statements however many campaigns there are. */
    @Test
    void listingTheCampaignsCostsTheSameForMoreCampaigns() {
        sql.clear();
        sessions.listAll((_, _) -> false);
        int few = sql.statements().size();

        for (int i = 0; i < 3; i++) {
            sessions.create(new CreateSessionRequest("More " + i, "GM"));
        }
        sql.clear();
        sessions.listAll((_, _) -> false);

        assertThat(sql.statements()).hasSize(few);
    }

    /**
     * The table projects' owner, which every generator request asks for, needs the signed-in user and their role: both
     * come from one read of the sign-in's identity and its user, not one read for each question.
     */
    @Test
    void theSignedInUserAndTheirRoleAreReadOnce() {
        String subject = UUID.randomUUID().toString();
        String email = "counted-" + subject + "@example.com";
        users.signedIn(Users.Account.google(subject, email, true, "Counted"));
        AppUser user = users.userOf(Users.Account.google(subject, email, true, "Counted")).orElseThrow();
        user.setStatus(UserStatus.APPROVED);
        appUsers.save(user);
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", subject, "email", email, "email_verified", true, "name", "Counted"), "sub");
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")));
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        sql.clear();

        assertThat(owners.of(request)).isEqualTo("user:" + user.getId());

        assertThat(sql.statements()).hasSize(2);
        assertThat(sql.statements()).filteredOn(statement -> statement.contains("user_identity")).hasSize(1);
        sql.clear();
        assertThat(access.currentSignIn(request).orElseThrow().role()).isEqualTo(Users.ServerRole.USER);
        assertThat(sql.statements()).hasSize(2);
    }
}
