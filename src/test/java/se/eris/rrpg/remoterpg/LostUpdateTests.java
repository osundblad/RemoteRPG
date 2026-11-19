package se.eris.rrpg.remoterpg;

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
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;

/** Two changes to the same thing at once: neither may be lost. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class LostUpdateTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;
    @Autowired
    TokenRepository tokens;
    @Autowired
    TransactionTemplate transaction;

    @Test
    void aChangeToATokenKeepsAMoveThatCommittedWhileItWasMade() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Concurrent", "GM"));
        var gm = new ParticipantPrincipal(info.participantId(), info.sessionId(), Role.GM);
        UUID mapId = sessions.snapshot(gm, info.sessionId()).maps().getFirst().id();
        UUID tokenId = board.addToken(gm, info.sessionId(), mapId,
                new AddTokenCommand(TokenType.PC, "Hero", null, 35, 35, "#ff0000", null, null)).token().id();

        transaction.executeWithoutResult(_ -> {
            Token token = tokens.findById(tokenId).orElseThrow(); // read before the move
            token.setLabel("Renamed");
            // A move commits meanwhile, in a transaction of its own.
            CompletableFuture.runAsync(() -> board.moveToken(gm, info.sessionId(), mapId,
                    new MoveTokenCommand(tokenId, 315, 105, 0.0, true))).join();
        });

        Token after = tokens.findById(tokenId).orElseThrow();
        assertThat(after.getLabel()).isEqualTo("Renamed");
        assertThat(after.getX()).isEqualTo(315);
        assertThat(after.getY()).isEqualTo(105);
    }
}
