package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Import(TestcontainersConfiguration.class)
@SpringBootTest
class TokenEditTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID npcToken;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Edit campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        player = joinAs(gmInfo.joinCode(), "Alice");
        // A revealed NPC on a revealed first map with fog off: the player can see it.
        npcToken = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Goblin", "Guards the gate", 50, 50, "#00ff00", null, null))
                .token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npcToken, true));
    }

    private TokenDto tokenOf(ParticipantPrincipal who) {
        return snapshots.snapshot(who, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(npcToken)).findFirst().orElseThrow();
    }

    @SuppressWarnings("SameParameterValue")
    private ParticipantPrincipal joinAs(String joinCode, String name) {
        SessionInfo info = members.join(new JoinSessionRequest(joinCode, name, null)).info();
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    @Test
    void theGmAndThePlayersSeeTheDescription() {
        assertThat(tokenOf(gm).description()).isEqualTo("Guards the gate");
        assertThat(tokenOf(player).description()).isEqualTo("Guards the gate");
    }

    @Test
    void theGmRenamesAndRecolorsATokenKeepingItsCharactersDescription() {
        var updated = tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "#112233", null)).token();
        assertThat(updated.label()).isEqualTo("Orc");
        assertThat(updated.description()).isEqualTo("Guards the gate");
        assertThat(updated.color()).isEqualTo("#112233");
        assertThat(tokenOf(gm).label()).isEqualTo("Orc");
        assertThat(tokenOf(gm).description()).isEqualTo("Guards the gate");
        assertThat(tokenOf(gm).color()).isEqualTo("#112233");
    }

    @Test
    void aBlankNameIsRejected() {
        assertThatThrownBy(() -> tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "   ", "#00ff00", null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void aBadColorIsRejected() {
        assertThatThrownBy(() -> tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "not-a-color", null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void anUnknownPictureIsRejected() {
        assertThatThrownBy(() -> tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "#00ff00", UUID.randomUUID())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400");
    }

    @Test
    void playersCannotEditTokensTheyDoNotOwn() {
        assertThatThrownBy(() -> tokenCommands.updateToken(player, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Hacked", "#00ff00", null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void playersCannotEditAnotherPlayersPc() {
        ParticipantPrincipal bob = joinAs(snapshots.snapshot(gm, sessionId).joinCode(), "Bob");
        UUID bobsPc = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Bob", "", 20, 20, "#0000ff", bob.participantId(), null))
                .token().id();
        assertThatThrownBy(() -> tokenCommands.updateToken(player, sessionId, mapId,
                new UpdateTokenCommand(bobsPc, "Hacked", "#00ff00", null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void aPlayerEditsTheirOwnTokensNameAndColor() {
        UUID pcToken = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.PC, "Alice", "secret", 10, 10, "#0000ff",
                        player.participantId(), null)).token().id();

        tokenCommands.updateToken(player, sessionId, mapId, new UpdateTokenCommand(pcToken, "Sir Alice", "#ff00ff", null));

        TokenDto forGm = snapshots.snapshot(gm, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(pcToken)).findFirst().orElseThrow();
        assertThat(forGm.label()).isEqualTo("Sir Alice");
        assertThat(forGm.color()).isEqualTo("#ff00ff");
        assertThat(forGm.description()).isEqualTo("secret");
    }

    @Test
    void aNewTokensDescriptionIsTrimmedAndCappedAtTwoThousandCharacters() {
        var added = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Ogre", "  " + "x".repeat(5000), 5, 5, "#00ff00", null, null))
                .token();
        assertThat(added.description()).hasSize(2000).doesNotStartWith(" ");
        assertThat(snapshots.snapshot(gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(added.id())).findFirst().orElseThrow().description()).hasSize(2000);
    }

    @Test
    void aTokenWithoutADescriptionHasAnEmptyOne() {
        var added = tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(TokenType.NPC, "Rat", null, 5, 5, "#00ff00", null, null)).token();
        assertThat(added.description()).isEmpty();
        assertThat(snapshots.snapshot(gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(added.id())).findFirst().orElseThrow().description()).isEmpty();
    }
}
