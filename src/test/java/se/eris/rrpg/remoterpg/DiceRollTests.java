package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Rolling dice: everybody sees a roll, except a hidden one, which only the GM and the roller see. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class DiceRollTests {

    @Autowired
    SessionService sessions;
    @Autowired
    DiceRolls dice;
    @Autowired
    PlayerFilter filter;

    ParticipantPrincipal gm;
    ParticipantPrincipal alice;
    ParticipantPrincipal bob;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Dice campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        alice = join(gmInfo.joinCode(), "Alice");
        bob = join(gmInfo.joinCode(), "Bob");
    }

    private ParticipantPrincipal join(String joinCode, String name) {
        SessionInfo info = sessions.join(new JoinSessionRequest(joinCode, name, null)).info();
        return new ParticipantPrincipal(info.participantId(), sessionId, Role.PLAYER);
    }

    private List<UUID> rollsSeenBy(ParticipantPrincipal viewer) {
        return sessions.snapshot(viewer, sessionId).rolls().stream().map(RollDto::id).toList();
    }

    @Test
    void aRollIsMadeOnTheServerAndSeenByEverybody() {
        RollDto roll = dice.roll(alice, sessionId, new RollCommand("  2d6+1 ", false));

        assertThat(roll.name()).isEqualTo("Alice");
        assertThat(roll.participantId()).isEqualTo(alice.participantId());
        assertThat(roll.notation()).isEqualTo("2d6+1");
        assertThat(roll.parts()).singleElement().satisfies(part -> {
            List<Integer> faces = part.terms().getFirst().dice();
            assertThat(faces).hasSize(2).allSatisfy(face -> assertThat(face).isBetween(1, 6));
            assertThat(roll.total()).isEqualTo(faces.get(0) + faces.get(1) + 1);
        });

        BoardEvent event = BoardEvent.rolled(roll);
        assertThat(event.type()).isEqualTo(EventType.ROLLED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(rollsSeenBy(gm)).containsExactly(roll.id());
        assertThat(rollsSeenBy(bob)).containsExactly(roll.id());
    }

    @Test
    void aHiddenRollIsSeenOnlyByTheGmAndTheRoller() {
        RollDto secret = dice.roll(alice, sessionId, new RollCommand("d20", true));
        RollDto gmSecret = dice.roll(gm, sessionId, new RollCommand("d100", true));

        assertThat(filter.forPlayers(BoardEvent.rolled(secret))).isNull();
        assertThat(rollsSeenBy(gm)).containsExactly(secret.id(), gmSecret.id());
        assertThat(rollsSeenBy(alice)).containsExactly(secret.id());
        assertThat(rollsSeenBy(bob)).isEmpty();
        // Seeing the board as the players do, the GM sees only the rolls all players see.
        assertThat(sessions.snapshot(gm, sessionId, true).rolls()).isEmpty();
    }

    @Test
    void diceThatCannotBeReadAreRefused() {
        assertThatThrownBy(() -> dice.roll(alice, sessionId, new RollCommand("2d6*2", false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unexpected '*'");
        assertThatThrownBy(() -> dice.roll(alice, sessionId, new RollCommand(null, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Enter dice");
        assertThat(rollsSeenBy(gm)).isEmpty();
    }

    @Test
    void onlyParticipantsRoll() {
        ParticipantPrincipal stranger = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        assertThatThrownBy(() -> dice.roll(stranger, sessionId, new RollCommand("d6", false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void theLogKeepsTheLatestTwoHundredRolls() {
        RollDto first = dice.roll(alice, sessionId, new RollCommand("d6", false));
        for (int i = 0; i < 200; i++) {
            dice.roll(bob, sessionId, new RollCommand("d6", false));
        }

        List<UUID> log = rollsSeenBy(gm);
        assertThat(log).hasSize(200).doesNotContain(first.id());
    }

    @Test
    void aDeletedCampaignForgetsItsRolls() {
        dice.roll(alice, sessionId, new RollCommand("d6", false));
        sessions.delete(gm, sessionId);

        assertThat(dice.visibleTo(gm, sessionId, false)).isEmpty();
    }
}
