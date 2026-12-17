package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.store.DelayedWrites;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

@ApplicationTest
class TokenEditTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    DelayedWrites delayed;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;
    UUID npcToken;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, snapshots, "Edit campaign");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
        player = joinAs(made.joinCode(), "Alice");
        // A revealed NPC on a revealed first map with fog off: the player can see it.
        npcToken = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Goblin", "Guards the gate", 50, 50, "#00ff00", null, null))
                .token().id();
        tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(npcToken, true));
    }

    private TokenDto tokenOf(ParticipantPrincipal who) {
        return board(snapshots, who, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(npcToken)).findFirst().orElseThrow();
    }

    @SuppressWarnings("SameParameterValue")
    private ParticipantPrincipal joinAs(String joinCode, String name) {
        SessionInfo info = members.join(new JoinSessionRequest(joinCode, name, null), null).info();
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
                new UpdateTokenCommand(npcToken, "Orc", "#112233", null, null)).token();
        assertThat(updated.label()).isEqualTo("Orc");
        assertThat(updated.description()).isEqualTo("Guards the gate");
        assertThat(updated.color()).isEqualTo("#112233");
        assertThat(tokenOf(gm).label()).isEqualTo("Orc");
        assertThat(tokenOf(gm).description()).isEqualTo("Guards the gate");
        assertThat(tokenOf(gm).color()).isEqualTo("#112233");
    }

    @Test
    void aBlankNameIsRejected() {
        refused(() -> tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "   ", "#00ff00", null, null)),
                HttpStatus.BAD_REQUEST, "Token label must be 1-50 characters");
    }

    @Test
    void aBadColorIsRejected() {
        refused(() -> tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "not-a-color", null, null)), HttpStatus.BAD_REQUEST, "hex value");
    }

    @Test
    void anUnknownPictureIsRejected() {
        refused(() -> tokenCommands.updateToken(gm, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Orc", "#00ff00", UUID.randomUUID(), null)),
                HttpStatus.BAD_REQUEST, "Unknown image");
    }

    @Test
    void playersCannotEditTokensTheyDoNotOwn() {
        refused(() -> tokenCommands.updateToken(player, sessionId, mapId,
                new UpdateTokenCommand(npcToken, "Hacked", "#00ff00", null, null)), HttpStatus.FORBIDDEN, "your own token");
    }

    @Test
    void playersCannotEditAnotherPlayersPc() {
        ParticipantPrincipal bob = joinAs(board(snapshots, gm, sessionId).joinCode(), "Bob");
        UUID bobsPc = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Bob", "", 20, 20, "#0000ff", bob.participantId(), null))
                .token().id();
        refused(() -> tokenCommands.updateToken(player, sessionId, mapId,
                new UpdateTokenCommand(bobsPc, "Hacked", "#00ff00", null, null)), HttpStatus.FORBIDDEN, "your own token");
    }

    /**
     * A label with the character NUL, which the database cannot store, is refused, and the token's change goes no
     * further: nothing of the campaign waits to be written.
     */
    @Test
    void aLabelWithANulIsRefused() {
        UUID pcToken = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Alice", "", 10, 10, "#0000ff", player.participantId(), null))
                .token().id();

        refused(() -> tokenCommands.updateToken(player, sessionId, mapId,
                new UpdateTokenCommand(pcToken, "Al\0ice", "#ff00ff", null, null)),
                HttpStatus.BAD_REQUEST, "NUL");

        assertThat(delayed.hasUnwritten(sessionId)).isFalse();
    }

    @Test
    void aPlayerEditsTheirOwnTokensNameAndColor() {
        UUID pcToken = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.PC, "Alice", "secret", 10, 10, "#0000ff",
                        player.participantId(), null)).token().id();

        tokenCommands.updateToken(player, sessionId, mapId, new UpdateTokenCommand(pcToken, "Sir Alice", "#ff00ff", null, null));

        TokenDto forGm = board(snapshots, gm, sessionId).maps().stream()
                .filter(m -> m.id().equals(mapId)).findFirst().orElseThrow()
                .tokens().stream().filter(t -> t.id().equals(pcToken)).findFirst().orElseThrow();
        assertThat(forGm.label()).isEqualTo("Sir Alice");
        assertThat(forGm.color()).isEqualTo("#ff00ff");
        assertThat(forGm.description()).isEqualTo("secret");
    }

    @Test
    void aNewTokensDescriptionIsTrimmedAndCappedAtTwoThousandCharacters() {
        var added = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Ogre", "  " + "x".repeat(5000), 5, 5, "#00ff00", null, null))
                .token();
        assertThat(added.description()).hasSize(2000).doesNotStartWith(" ");
        assertThat(board(snapshots, gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(added.id())).findFirst().orElseThrow().description()).hasSize(2000);
    }

    @Test
    void aTokenWithoutADescriptionHasAnEmptyOne() {
        var added = tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(TokenType.NPC, "Rat", null, 5, 5, "#00ff00", null, null)).token();
        assertThat(added.description()).isEmpty();
        assertThat(board(snapshots, gm, sessionId).maps().getFirst().tokens().stream()
                .filter(t -> t.id().equals(added.id())).findFirst().orElseThrow().description()).isEmpty();
    }
}
