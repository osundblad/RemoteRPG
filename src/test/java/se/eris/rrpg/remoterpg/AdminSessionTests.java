package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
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
import se.eris.rrpg.remoterpg.service.ImageService;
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
    ImageService images;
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
        SessionInfo adminInfo = sessions.create(new CreateSessionRequest("Admin campaign", "Keeper GM"));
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
        imageRepository.save(new StoredImage(target.sessionId(), "goblin", ImageType.TOKEN, "image/png", new byte[]{1}));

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
    void uploadingDerivesTheNameFromTheFilenameWithoutExtension() {
        ParticipantPrincipal gm = new ParticipantPrincipal(target.participantId(), target.sessionId(), Role.GM);
        UUID id = images.store(gm, target.sessionId(), TestImages.png("Red Dragon.png"), ImageType.TOKEN);

        assertThat(images.list(admin, target.sessionId()))
                .filteredOn(image -> image.id().equals(id))
                .singleElement()
                .satisfies(image -> {
                    assertThat(image.name()).isEqualTo("Red Dragon");
                    assertThat(image.type()).isEqualTo(ImageType.TOKEN);
                });
    }

    @Test
    void gameMastersCanListAndRenameImages() {
        UUID id = imageRepository.save(
                new StoredImage(target.sessionId(), "old", ImageType.BACKGROUND, "image/png", new byte[]{1})).getId();

        assertThat(images.list(admin, target.sessionId()))
                .extracting(image -> image.id())
                .contains(id);

        assertThat(images.rename(admin, target.sessionId(), id, "  Throne Room  ").name()).isEqualTo("Throne Room");
        assertThat(imageRepository.findById(id)).get().extracting(StoredImage::getName).isEqualTo("Throne Room");
    }

    @Test
    void gameMastersCanFetchAnyCampaignsImageBytesButPlayersCannot() {
        UUID id = imageRepository.save(
                new StoredImage(target.sessionId(), "cave", ImageType.BACKGROUND, "image/png", new byte[]{1, 2, 3}))
                .getId();

        assertThat(images.getForAdmin(admin, target.sessionId(), id).getData()).containsExactly(1, 2, 3);
        assertThatThrownBy(() -> images.getForAdmin(player, target.sessionId(), id))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void renamingToABlankNameIsRejected() {
        UUID id = imageRepository.save(
                new StoredImage(target.sessionId(), "old", ImageType.TOKEN, "image/png", new byte[]{1})).getId();

        assertThatThrownBy(() -> images.rename(admin, target.sessionId(), id, "   "))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("400");
    }

    @Test
    void playersCannotListOrRenameImages() {
        UUID id = imageRepository.save(
                new StoredImage(target.sessionId(), "old", ImageType.TOKEN, "image/png", new byte[]{1})).getId();

        assertThatThrownBy(() -> images.list(player, target.sessionId()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThatThrownBy(() -> images.rename(player, target.sessionId(), id, "New"))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void onlyBackgroundImagesAreListedForReuse() {
        ParticipantPrincipal gm = new ParticipantPrincipal(target.participantId(), target.sessionId(), Role.GM);
        UUID background = imageRepository.save(
                new StoredImage(target.sessionId(), "cave", ImageType.BACKGROUND, "image/png", new byte[]{1})).getId();
        imageRepository.save(new StoredImage(target.sessionId(), "goblin", ImageType.TOKEN, "image/png", new byte[]{1}));

        assertThat(images.listBackgrounds(gm, target.sessionId()))
                .extracting(image -> image.id())
                .containsExactly(background);
    }

    @Test
    void onlyTokenImagesAreListedForReuse() {
        ParticipantPrincipal gm = new ParticipantPrincipal(target.participantId(), target.sessionId(), Role.GM);
        imageRepository.save(new StoredImage(target.sessionId(), "cave", ImageType.BACKGROUND, "image/png", new byte[]{1}));
        UUID token = imageRepository.save(
                new StoredImage(target.sessionId(), "goblin", ImageType.TOKEN, "image/png", new byte[]{1})).getId();

        assertThat(images.listByType(gm, target.sessionId(), ImageType.TOKEN))
                .extracting(image -> image.id())
                .containsExactly(token);
    }

    @Test
    void gameMastersCanSwitchToAnyCampaignAsItsGameMaster() {
        SessionInfo gm = sessions.gameMasterOf(admin, target.sessionId());

        assertThat(gm.participantId()).isEqualTo(target.participantId());
        assertThat(gm.role()).isEqualTo(Role.GM);
        assertThat(gm.joinCode()).isEqualTo(target.joinCode());
        SessionInfo entered = sessions.join(
                new JoinSessionRequest(gm.joinCode(), gm.displayName(), gm.rejoinKey())).info();
        assertThat(entered.participantId()).isEqualTo(target.participantId());
        assertThat(entered.role()).isEqualTo(Role.GM);
    }

    @Test
    void playersCannotSwitchToAnotherCampaignAsItsGameMaster() {
        assertThatThrownBy(() -> sessions.gameMasterOf(player, target.sessionId()))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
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
        UUID imageId = imageRepository.save(
                new StoredImage(target.sessionId(), "goblin", ImageType.TOKEN, "image/png", new byte[]{1})).getId();
        SessionInfo other = sessions.create(new CreateSessionRequest("Untouched", "Their GM"));
        UUID othersImage = imageRepository.save(
                new StoredImage(other.sessionId(), "orc", ImageType.TOKEN, "image/png", new byte[]{2})).getId();

        sessions.delete(admin, target.sessionId());

        assertThat(sessionRepository.existsById(target.sessionId())).isFalse();
        assertThat(mapRepository.findById(targetMap)).isEmpty();
        assertThat(participantRepository.findById(target.participantId())).isEmpty();
        assertThat(tokenRepository.findById(tokenId)).isEmpty();
        assertThat(imageRepository.findById(imageId)).isEmpty();
        // The images are deleted in one statement, for that campaign only.
        assertThat(imageRepository.findById(othersImage)).isPresent();
    }
}
