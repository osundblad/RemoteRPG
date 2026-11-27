package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.session.jdbc.JdbcIndexedSessionRepository;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.store.CampaignLoader;
import se.eris.rrpg.remoterpg.store.Kinds;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * How many statements common reads and writes cost: a campaign in memory is read with none, a campaign is loaded with
 * one per table whatever it holds, and a new token is one insert.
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
}
