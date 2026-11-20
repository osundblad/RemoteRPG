package se.eris.rrpg.remoterpg;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** How many statements common reads and writes cost: a map's tokens must not cost one query per token. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class QueryCountTests {

    @Autowired
    SessionService sessions;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    TokenRepository tokens;
    @Autowired
    EntityManagerFactory factory;
    @Autowired
    TransactionTemplate transaction;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;

    private Statistics statistics() {
        return factory.unwrap(SessionFactory.class).getStatistics();
    }

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Counted", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = sessions.snapshot(gm, sessionId).maps().getFirst().id();
        for (int i = 0; i < 20; i++) {
            tokenCommands.addToken(gm, sessionId, mapId,
                    new AddTokenCommand(TokenType.NPC, "Goblin " + i, null, 10 * i, 10, "#00ff00", null, null));
        }
    }

    @Test
    void aMapsTokensLoadInAFewStatements_notOnePerToken() {
        statistics().clear();

        List<Token> loaded = transaction.execute(_ -> {
            List<Token> all = tokens.findByMapIdOrderByCreatedAt(mapId);
            all.forEach(token -> token.getStates().size());
            return all;
        });

        assertThat(loaded).hasSize(20);
        assertThat(statistics().getPrepareStatementCount()).isLessThanOrEqualTo(4);
    }

    @Test
    void savingANewTokenOnlyInsertsIt() {
        Token token = new Token(sessionId, mapId, TokenType.NPC, "Orc", 0, 0, "#ff0000", null, null);
        statistics().clear();

        transaction.executeWithoutResult(_ -> tokens.save(token));

        // Just the insert: no select first to see whether the token (with its id set already) exists.
        assertThat(statistics().getEntityLoadCount()).isZero();
        assertThat(statistics().getEntityInsertCount()).isEqualTo(1);
        assertThat(statistics().getPrepareStatementCount()).isEqualTo(1);
    }
}
