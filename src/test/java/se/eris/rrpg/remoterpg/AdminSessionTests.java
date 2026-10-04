package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.StoredImage;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class AdminSessionTests {

    @Autowired
    SessionService sessions;
    @Autowired
    BoardService board;
    @Autowired
    GameSessionRepository sessionRepository;
    @Autowired
    GameMapRepository mapRepository;
    @Autowired
    ParticipantRepository participantRepository;
    @Autowired
    TokenRepository tokenRepository;
    @Autowired
    StoredImageRepository imageRepository;

    ParticipantPrincipal admin;
    ParticipantPrincipal player;
    SessionInfo target;
    UUID targetMap;

    @BeforeEach
    void setUp() {
        SessionInfo adminInfo = sessions.create(new CreateSessionRequest("Admin campaign", "Admin GM"));
        admin = new ParticipantPrincipal(adminInfo.participantId(), adminInfo.sessionId(), Role.GM);

        target = sessions.create(new CreateSessionRequest("Target campaign", "Target GM"));
        targetMap = sessions.snapshot(
                new ParticipantPrincipal(target.participantId(), target.sessionId(), Role.GM), target.sessionId())
                .maps().getFirst().id();
        SessionInfo joined = sessions.join(new JoinSessionRequest(target.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(joined.participantId(), target.sessionId(), Role.PLAYER);
    }

    @Test
    void gameMastersCanListEverySessionWithDetails() {
        imageRepository.save(new StoredImage(target.sessionId(), "image/png", new byte[]{1}));

        assertThat(sessions.listAll(admin))
                .filteredOn(summary -> summary.id().equals(target.sessionId()))
                .singleElement()
                .satisfies(summary -> {
                    assertThat(summary.name()).isEqualTo("Target campaign");
                    assertThat(summary.joinCode()).isEqualTo(target.joinCode());
                    assertThat(summary.gameMaster()).isEqualTo("Target GM");
                    assertThat(summary.participantCount()).isEqualTo(2);
                    assertThat(summary.mapCount()).isEqualTo(1);
                    assertThat(summary.imageCount()).isEqualTo(1);
                    assertThat(summary.createdAt()).isNotNull();
                });
    }

    @Test
    void playersCannotListOrDeleteSessions() {
        assertThatThrownBy(() -> sessions.listAll(player)).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
        assertThatThrownBy(() -> sessions.delete(player, target.sessionId())).isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("403");
        assertThat(sessionRepository.existsById(target.sessionId())).isTrue();
    }

    @Test
    void deletingASessionRemovesItsRelationalDataAndImages() {
        UUID tokenId = board.addToken(
                new ParticipantPrincipal(target.participantId(), target.sessionId(), Role.GM),
                target.sessionId(), targetMap,
                new AddTokenCommand(TokenType.NPC, "Goblin", null, 10, 10, "#00ff00", null, null))
                .token().id();
        UUID imageId = imageRepository.save(new StoredImage(target.sessionId(), "image/png", new byte[]{1})).getId();

        sessions.delete(admin, target.sessionId());

        assertThat(sessionRepository.existsById(target.sessionId())).isFalse();
        assertThat(mapRepository.findById(targetMap)).isEmpty();
        assertThat(participantRepository.findById(target.participantId())).isEmpty();
        assertThat(tokenRepository.findById(tokenId)).isEmpty();
        assertThat(imageRepository.findById(imageId)).isEmpty();
    }
}
