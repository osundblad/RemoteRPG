package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/** Rolling dice: everybody sees a roll, except a hidden one, which only the GM and the roller see. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class DiceRollTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    DiceRolls dice;
    @Autowired
    PlayerFilter filter;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    MapService maps;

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

    /** An ordinary roll. */
    private static RollCommand ordinary(String notation, boolean hidden) {
        return new RollCommand(notation, hidden, null, false, null, null, null);
    }

    /** The dice rolled once for each PC on the map. */
    private static RollCommand forEachPc(String notation, boolean hidden, UUID mapId) {
        return new RollCommand(notation, hidden, mapId, true, null, null, null);
    }

    private ParticipantPrincipal join(String joinCode, String name) {
        SessionInfo info = members.join(new JoinSessionRequest(joinCode, name, null)).info();
        return new ParticipantPrincipal(info.participantId(), sessionId, Role.PLAYER);
    }

    private List<UUID> rollsSeenBy(ParticipantPrincipal viewer) {
        return snapshots.snapshot(viewer, sessionId).rolls().stream().map(RollDto::id).toList();
    }

    @Test
    void aRollIsMadeOnTheServerAndSeenByEverybody() {
        RollDto roll = dice.roll(alice, sessionId, ordinary("  2d6+1 ", false));

        assertThat(roll.name()).isEqualTo("Alice");
        assertThat(roll.participantId()).isEqualTo(alice.participantId());
        assertThat(roll.notation()).isEqualTo("2d6+1");
        assertThat(roll.results()).singleElement().satisfies(result -> {
            List<Integer> faces = result.parts().getFirst().terms().getFirst().dice();
            assertThat(faces).hasSize(2).allSatisfy(face -> assertThat(face).isBetween(1, 6));
            assertThat(result.total()).isEqualTo(faces.get(0) + faces.get(1) + 1);
        });

        BoardEvent event = BoardEvent.rolled(roll);
        assertThat(event.type()).isEqualTo(EventType.ROLLED);
        assertThat(filter.forPlayers(event)).isEqualTo(event);
        assertThat(rollsSeenBy(gm)).containsExactly(roll.id());
        assertThat(rollsSeenBy(bob)).containsExactly(roll.id());
    }

    @Test
    void aRollTakesTheIdItsRollerChoseAndALabel_onlyOneRollPerId() {
        UUID id = UUID.randomUUID();
        RollDto roll = dice.roll(alice, sessionId,
                new RollCommand("d20", false, null, false, null, id, "  Hit location of Orc "));

        assertThat(roll.id()).isEqualTo(id);
        assertThat(roll.label()).isEqualTo("Hit location of Orc");
        assertThat(rollsSeenBy(bob)).containsExactly(id);
        assertThat(dice.roll(alice, sessionId, ordinary("d6", false)).label()).isNull();
        assertThatThrownBy(() -> dice.roll(bob, sessionId, new RollCommand("d20", false, null, false, null, id, null)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("already a roll with that id");
        assertThatThrownBy(() -> dice.roll(bob, sessionId,
                new RollCommand("d20", false, null, false, null, null, "x".repeat(81))))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("at most 80 characters");
        assertThat(dice.roll(bob, sessionId, new RollCommand("d20", false, null, false, null, null, "  ")).label())
                .isNull();
    }

    @Test
    void diceWithoutASignBetweenThemAreSeparateRolls() {
        RollDto roll = dice.roll(alice, sessionId, ordinary("d20 d20 d6+1", false));

        assertThat(roll.results()).hasSize(3);
        assertThat(roll.results().get(0).total()).isBetween(1, 20);
        assertThat(roll.results().get(1).total()).isBetween(1, 20);
        assertThat(roll.results().get(2).total()).isBetween(2, 7);
    }

    @Test
    void aHiddenRollIsSeenOnlyByTheGmAndTheRoller() {
        RollDto secret = dice.roll(alice, sessionId, ordinary("d20", true));
        RollDto gmSecret = dice.roll(gm, sessionId, ordinary("d100", true));

        assertThat(filter.forPlayers(BoardEvent.rolled(secret))).isNull();
        assertThat(rollsSeenBy(gm)).containsExactly(secret.id(), gmSecret.id());
        assertThat(rollsSeenBy(alice)).containsExactly(secret.id());
        assertThat(rollsSeenBy(bob)).isEmpty();
        // Seeing the board as the players do, the GM sees only the rolls all players see.
        assertThat(snapshots.snapshot(gm, sessionId, true).rolls()).isEmpty();
    }

    @Test
    void aRollInThePlayerViewIsSeenOnlyByGms_alsoWhileTheyLookAsThePlayers() {
        RollDto tried = dice.roll(gm, sessionId, new RollCommand("d20", false, null, false, true, null, null));

        assertThat(tried.preview()).isTrue();
        assertThat(tried.hidden()).isTrue();
        assertThat(filter.forPlayers(BoardEvent.rolled(tried))).isNull();
        assertThat(rollsSeenBy(gm)).containsExactly(tried.id());
        assertThat(rollsSeenBy(alice)).isEmpty();
        assertThat(snapshots.snapshot(gm, sessionId, true).rolls()).extracting(RollDto::id).containsExactly(tried.id());
        // Only a GM's roll can be one: a player's is an ordinary roll.
        RollDto aliceRoll = dice.roll(alice, sessionId, new RollCommand("d20", false, null, false, true, null, null));
        assertThat(aliceRoll.preview()).isFalse();
        assertThat(aliceRoll.hidden()).isFalse();
    }

    @Test
    void theGmRollsOnceForEachPcOnTheMapSortedByName() {
        UUID mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        UUID otherMap = maps.addMap(gm, sessionId, new AddMapCommand("Cellar")).map().id();
        UUID zed = token(mapId, TokenType.PC, "zed");
        UUID ada = token(mapId, TokenType.PC, "Ada");
        token(mapId, TokenType.NPC, "Goblin");
        token(otherMap, TokenType.PC, "Elsewhere");

        RollDto roll = dice.roll(gm, sessionId, forEachPc("2d6", true, mapId));

        assertThat(roll.results()).isEmpty();
        assertThat(roll.hidden()).isTrue();
        assertThat(roll.pcs()).extracting(RollDto.PcRoll::tokenId, RollDto.PcRoll::name)
                .containsExactly(tuple(ada, "Ada"), tuple(zed, "zed"));
        assertThat(roll.pcs()).allSatisfy(pc -> assertThat(pc.results()).singleElement().satisfies(result -> {
            List<Integer> faces = result.parts().getFirst().terms().getFirst().dice();
            assertThat(faces).hasSize(2).allSatisfy(face -> assertThat(face).isBetween(1, 6));
            assertThat(result.total()).isEqualTo(faces.get(0) + faces.get(1));
        }));
        assertThat(rollsSeenBy(gm)).containsExactly(roll.id());

        // Separate rolls for all PCs: every PC gets each of them.
        RollDto twice = dice.roll(gm, sessionId, forEachPc("d20 d20", false, mapId));
        assertThat(twice.pcs()).allSatisfy(pc -> assertThat(pc.results()).hasSize(2));
    }

    @Test
    void onlyTheGmRollsForAllPcsAndOnlyWhereThereArePcs() {
        UUID mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        assertThatThrownBy(() -> dice.roll(gm, sessionId, forEachPc("d20", false, mapId)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("no PCs");
        assertThatThrownBy(() -> dice.roll(gm, sessionId, forEachPc("d20", false, UUID.randomUUID())))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Choose a map");

        token(mapId, TokenType.PC, "Ada");
        assertThatThrownBy(() -> dice.roll(alice, sessionId, forEachPc("d20", false, mapId)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
        assertThat(rollsSeenBy(gm)).isEmpty();
    }

    private UUID token(UUID mapId, TokenType type, String label) {
        return tokenCommands.addToken(gm, sessionId, mapId,
                new AddTokenCommand(type, label, null, 35, 35, "#ff0000", null, null)).token().id();
    }

    @Test
    void diceThatCannotBeReadAreRefused() {
        assertThatThrownBy(() -> dice.roll(alice, sessionId, ordinary("2d6*2", false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Unexpected '*'");
        assertThatThrownBy(() -> dice.roll(alice, sessionId, ordinary(null, false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Enter dice");
        assertThat(rollsSeenBy(gm)).isEmpty();
    }

    @Test
    void onlyParticipantsRoll() {
        ParticipantPrincipal stranger = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        assertThatThrownBy(() -> dice.roll(stranger, sessionId, ordinary("d6", false)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("403");
    }

    @Test
    void theLogKeepsTheLatestTwoHundredRolls() {
        RollDto first = dice.roll(alice, sessionId, ordinary("d6", false));
        for (int i = 0; i < 200; i++) {
            dice.roll(bob, sessionId, ordinary("d6", false));
        }

        List<UUID> log = rollsSeenBy(gm);
        assertThat(log).hasSize(200).doesNotContain(first.id());
    }

    @Test
    void aDeletedCampaignForgetsItsRolls() {
        dice.roll(alice, sessionId, ordinary("d6", false));
        sessions.deleteCampaign(sessionId);

        assertThat(dice.visibleTo(gm, sessionId, false)).isEmpty();
    }
}
