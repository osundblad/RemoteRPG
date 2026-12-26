package se.eris.rrpg.remoterpg;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.session.Session;
import org.springframework.session.SessionRepository;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.LightService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.UserChanges;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.UsersProbe;
import se.eris.rrpg.remoterpg.store.CampaignLoader;
import se.eris.rrpg.remoterpg.store.Kinds;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * How many statements common reads and writes cost: a campaign in memory is read with none, a campaign is loaded with
 * one per table whatever it holds, a new token is one insert, and the user signed in on a browser is read once.
 */
@ApplicationTest
class QueryCountTests {

    @Autowired
    UserChanges userChanges;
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
    FogService fog;
    @Autowired
    LightService lights;
    @Autowired
    CountedSql.Counter sql;
    @Autowired
    TransactionTemplate transaction;
    @Autowired
    FindByIndexNameSessionRepository<? extends Session> httpSessions;
    @Autowired
    Users users;
    @Autowired
    AppUserRepository appUsers;
    @Autowired
    UserAccess access;
    @Autowired
    GeneratorOwner owners;
    @Autowired
    CampaignMembers members;
    @Autowired
    MockMvc mvc;
    @Autowired
    @Qualifier("taskScheduler")
    ThreadPoolTaskScheduler scheduledTasks;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;
    String joinCode;

    @BeforeEach
    void setUp() {
        // What the classes before this one in the shared context left running would be counted as this test's
        AwaitFog.backgroundDone(fog, lights);
        UsersProbe.keepAgain(userChanges);
        TestCampaign made = TestCampaign.create(sessions, snapshots, "Counted");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        joinCode = made.joinCode();
        for (int i = 0; i < 20; i++) {
            tokenCommands.addToken(gm, sessionId, mapId,
                    Dtos.addToken(TokenType.NPC, "Goblin " + i, null, 10 * i, 10, "#00ff00", null, null));
        }
    }

    /** It would run at every full minute, and what it does be counted as the test's. */
    @Test
    void theCleanupOfExpiredSessionsIsOffWhereSqlIsCounted() {
        assertThat(httpSessions).extracting("sessions.taskScheduler").isNull(); // the ones in the database
    }

    /**
     * The session reminders read the planned sessions every minute on the scheduled tasks' thread: what they read
     * there is not the test's, however the timing falls. The same read on the test's own thread is counted.
     */
    @Test
    void whatTheScheduledTasksReadIsNotCounted() throws Exception {
        sql.clear();

        CompletableFuture.runAsync(() -> transaction.execute(_ -> appUsers.count()), scheduledTasks)
                .get(10, TimeUnit.SECONDS);

        assertThat(sql.statements()).isEmpty();
        assertThat(sql.connections()).isZero();

        transaction.execute(_ -> appUsers.count());

        assertThat(sql.statements()).singleElement().asString().contains("app_user");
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

        // How long it waits for a lock, just the insert, and the id of the save: nothing read first, and no states,
        // wounds or weapons.
        assertThat(sql.statements()).satisfiesExactly(
                wait -> assertThat(wait).startsWith("set local lock_timeout"),
                insert -> assertThat(insert).startsWith("insert into token "),
                save -> assertThat(save).startsWith("insert into campaign_save "));
    }

    /** A signed-in user, an admin or not, joins the campaign. */
    private void joinAsUser(String name, boolean admin) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(UserStatus.APPROVED);
        user.setAdmin(admin);
        appUsers.save(user);
        members.join(new JoinSessionRequest(joinCode, null, null), user.getId());
    }

    /** The board's people: which of their users are admins is asked of no statement, however many of them there are. */
    @Test
    void theBoardReadsWhoIsAnAdminFromMemory_forAllTheMembers() {
        joinAsUser("Admin", true);
        sql.clear();
        board(snapshots, gm, sessionId);
        int few = sql.statements().size();

        for (int i = 0; i < 3; i++) {
            joinAsUser("Member " + i, false);
        }
        sql.clear();
        var board = board(snapshots, gm, sessionId);

        assertThat(sql.statements()).hasSize(few);
        assertThat(sql.statements()).filteredOn(statement -> statement.contains("app_user")).isEmpty();
        assertThat(board.participants()).hasSize(5).filteredOn(ParticipantDto::admin).hasSize(1);
    }

    /** The admin page's list of campaigns: the same few statements however many campaigns there are. */
    @Test
    void listingTheCampaignsCostsTheSameForMoreCampaigns() {
        sql.clear();
        sessions.listAll(null, (_, _) -> false, (_, _) -> false);
        int few = sql.statements().size();

        for (int i = 0; i < 3; i++) {
            sessions.create(new CreateSessionRequest("More " + i, "GM"), null);
        }
        sql.clear();
        sessions.listAll(null, (_, _) -> false, (_, _) -> false);

        assertThat(sql.statements()).hasSize(few);
    }

    /**
     * The table projects' owner, which every generator request asks for, needs the signed-in user and their role: both
     * come from the users kept in memory, read again after the last change of a user, with no statement of their own.
     */
    @Test
    void theSignedInUserAndTheirRoleAskTheDatabaseNothing() {
        String subject = UUID.randomUUID().toString();
        String email = "counted-" + subject + "@example.com";
        users.signedIn(Users.Account.google(subject, email, true, "Counted"), null);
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

        assertThat(sql.statements()).isEmpty();
        assertThat(access.currentSignIn(request).orElseThrow().role()).isEqualTo(Users.ServerRole.USER);
        assertThat(sql.statements()).isEmpty();
    }

    /**
     * A request for one of the app's files reads nothing: not the HTTP session, nor who is signed in on the browser. A
     * request to the API reads the HTTP session, and who is signed in from the users kept in memory.
     */
    @Test
    void theAppsFilesReadNothing_andTheApiReadsNoUsers() throws Exception {
        String subject = UUID.randomUUID().toString();
        String email = "files-" + subject + "@example.com";
        users.signedIn(Users.Account.google(subject, email, true, "Files"), null);
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", subject, "email", email, "email_verified", true, "name", "Files"), "sub");
        String sessionId = saved(httpSessions, HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")));
        Cookie browser = new Cookie("SESSION",
                Base64.getEncoder().encodeToString(sessionId.getBytes(StandardCharsets.UTF_8)));
        sql.clear();

        mvc.perform(MockMvcRequestBuilders.get("/assets/app.js").cookie(browser)).andReturn();
        assertThat(sql.statements()).isEmpty();

        MvcResult logins = mvc.perform(MockMvcRequestBuilders.get("/api/me/logins").cookie(browser)).andReturn();
        assertThat(logins.getResponse().getStatus()).isEqualTo(200);
        assertThat(sql.statements()).isNotEmpty().noneMatch(statement -> statement.contains("user_identity")
                || statement.contains("app_user"));
    }

    /**
     * The home page's list of a user's campaigns names their game masters with one query, however many campaigns
     * there are, and reads none of them into memory.
     */
    @Test
    void theListOfCampaignsNamesTheirGameMastersInOneQuery() {
        String subject = UUID.randomUUID().toString();
        Users.Account account = Users.Account.google(subject, "gms-" + subject + "@example.com", true, "Gwen");
        users.signedIn(account, null);
        UUID userId = users.userOf(account).orElseThrow().getId();
        for (int i = 0; i < 3; i++) {
            sessions.create(new CreateSessionRequest("Listed " + i + " " + subject, null), userId);
        }
        sql.clear();

        assertThat(members.loginsOf(List.of(), userId)).hasSize(3)
                .allSatisfy(info -> assertThat(info.gmName()).isEqualTo("Gwen"));
        assertThat(sql.statements()).filteredOn(statement -> statement.contains("t.role = 'GM'")).hasSize(1);
    }

    /** The id of a new HTTP session saved with the attribute. */
    private static <S extends Session> String saved(SessionRepository<S> repository, String name, Object value) {
        S session = repository.createSession();
        session.setAttribute(name, value);
        repository.save(session);
        return session.getId();
    }
}
