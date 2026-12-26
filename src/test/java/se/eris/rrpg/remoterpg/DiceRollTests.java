package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.RollRefusedException;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.ws.PlayerFilter;
import tools.jackson.databind.json.JsonMapper;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** Rolling dice: everybody sees a roll, except a hidden one, which only the GM and the roller see. */
@ApplicationTest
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
    @Autowired
    JsonMapper json;

    ParticipantPrincipal gm;
    ParticipantPrincipal alice;
    ParticipantPrincipal bob;
    UUID sessionId;

    @BeforeEach
    void setUp() {
        TestCampaign made = TestCampaign.create(sessions, snapshots, "Dice campaign");
        sessionId = made.sessionId();
        gm = made.gm();
        alice = join(made.joinCode(), "Alice");
        bob = join(made.joinCode(), "Bob");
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
        SessionInfo info = members.join(new JoinSessionRequest(joinCode, name, null), null).info();
        return new ParticipantPrincipal(info.participantId(), sessionId, Role.PLAYER);
    }

    private List<UUID> rollsSeenBy(ParticipantPrincipal viewer) {
        return board(snapshots, viewer, sessionId).rolls().stream().map(RollDto::id).toList();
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
    void aRollMayBeAFormulaOrATest() {
        RollDto formula = dice.roll(alice, sessionId, ordinary("\"Boon\" floor(2d6 / 2) + 10", false));
        RollDto hit = dice.roll(alice, sessionId, ordinary("d100 <= 100", false));
        RollDto miss = dice.roll(alice, sessionId, ordinary("d20 > 20", false));

        assertThat(formula.results()).singleElement().satisfies(result -> {
            assertThat(result.parts()).singleElement().satisfies(part -> {
                assertThat(part.label()).isEqualTo("Boon");
                assertThat(part.formula()).isTrue();
                assertThat(part.terms()).singleElement().satisfies(term -> assertThat(term.dice()).hasSize(2));
            });
            assertThat(result.total()).isBetween(11, 16);
        });
        assertThat(hit.results()).singleElement().satisfies(result -> assertThat(result.success()).isTrue());
        assertThat(miss.results()).singleElement().satisfies(result -> assertThat(result.success()).isFalse());
    }

    /** What was typed is at fault, and the board is as it was; without PCs on the map, the map may be another. */
    @Test
    void diceThatCannotBeRolledAreRefusedAsARoll_butNotAMapWithoutPcs() {
        for (String typed : List.of("2x6", "d20 \uD83D\uDEE1", "101d6", "1 / (d1 - 1)")) {
            assertThatThrownBy(() -> dice.roll(alice, sessionId, ordinary(typed, false))).as(typed)
                    .isInstanceOf(RollRefusedException.class);
        }
        assertThatThrownBy(() -> dice.roll(gm, sessionId, forEachPc("d20", false, UUID.randomUUID())))
                .isNotInstanceOf(RollRefusedException.class);
    }

    @Test
    void aFormulaTheDiceMakeImpossibleIsRefused_andNotLogged() {
        refused(() -> dice.roll(alice, sessionId, ordinary("1 / (d1 - 1)", false)), HttpStatus.BAD_REQUEST,
                "Division by zero");

        assertThat(rollsSeenBy(gm)).isEmpty();
    }

    @Test
    void theLogSendsOnlyWhatARollHas() {
        String plain = json.writeValueAsString(dice.roll(alice, sessionId, ordinary("2d6+1", false)));
        String kept = json.writeValueAsString(dice.roll(alice, sessionId, ordinary("4d6kh3", false)));

        assertThat(plain).doesNotContain("dropped", "exploded", "successes", "compared", "formula", "success",
                "\"text\"");
        assertThat(kept).contains("\"dropped\":[");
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
        refused(() -> dice.roll(bob, sessionId, new RollCommand("d20", false, null, false, null, id, null)),
                HttpStatus.BAD_REQUEST, "already a roll with that id");
        refused(() -> dice.roll(bob, sessionId,
                new RollCommand("d20", false, null, false, null, null, "x".repeat(81))),
                HttpStatus.BAD_REQUEST, "at most 80 characters");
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
        assertThat(board(snapshots, gm, sessionId, true).rolls()).isEmpty();
    }

    @Test
    void aRollInThePlayerViewIsSeenOnlyByGms_alsoWhileTheyLookAsThePlayers() {
        RollDto tried = dice.roll(gm, sessionId, new RollCommand("d20", false, null, false, true, null, null));

        assertThat(tried.preview()).isTrue();
        assertThat(tried.hidden()).isTrue();
        assertThat(filter.forPlayers(BoardEvent.rolled(tried))).isNull();
        assertThat(rollsSeenBy(gm)).containsExactly(tried.id());
        assertThat(rollsSeenBy(alice)).isEmpty();
        assertThat(board(snapshots, gm, sessionId, true).rolls()).extracting(RollDto::id).containsExactly(tried.id());
        // Only a GM's roll can be one: a player's is an ordinary roll.
        RollDto aliceRoll = dice.roll(alice, sessionId, new RollCommand("d20", false, null, false, true, null, null));
        assertThat(aliceRoll.preview()).isFalse();
        assertThat(aliceRoll.hidden()).isFalse();
    }

    @Test
    void theGmRollsOnceForEachPcOnTheMapSortedByName() {
        UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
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
    void aRollForAllPcsIsLimitedForAllOfThemTogether() {
        UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
        for (int i = 0; i < 21; i++) {
            token(mapId, TokenType.PC, "PC " + i);
        }

        refused(() -> dice.roll(gm, sessionId, forEachPc("100d6", false, mapId)), HttpStatus.BAD_REQUEST,
                "too many dice for 21 PCs: roll at most 2,000");
        refused(() -> dice.roll(gm, sessionId, forEachPc("1<1 ".repeat(49), false, mapId)), HttpStatus.BAD_REQUEST,
                "too many dice for 21 PCs");
        assertThat(rollsSeenBy(gm)).isEmpty();

        assertThat(dice.roll(gm, sessionId, forEachPc("10d6+5 d20", false, mapId)).pcs()).hasSize(21);
    }

    /** The PCs' names on a roll for every PC lose their emoji, as the other names in the dice log do. */
    @Test
    void aRollForEveryPcNamesThePcsWithoutEmoji() {
        UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
        UUID ada = token(mapId, TokenType.PC, "Ada \uD83D\uDEE1\uFE0F");
        UUID shield = token(mapId, TokenType.PC, "\uD83D\uDEE1\uFE0F");

        RollDto roll = dice.roll(gm, sessionId, forEachPc("d20", false, mapId));

        assertThat(roll.pcs()).extracting(RollDto.PcRoll::tokenId, RollDto.PcRoll::name)
                .containsExactlyInAnyOrder(tuple(ada, "Ada"), tuple(shield, "Token"));
    }

    @Test
    void onlyTheGmRollsForAllPcsAndOnlyWhereThereArePcs() {
        UUID mapId = board(snapshots, gm, sessionId).maps().getFirst().id();
        refused(() -> dice.roll(gm, sessionId, forEachPc("d20", false, mapId)), HttpStatus.BAD_REQUEST, "no PCs");
        refused(() -> dice.roll(gm, sessionId, forEachPc("d20", false, UUID.randomUUID())),
                HttpStatus.BAD_REQUEST, "Choose a map");

        token(mapId, TokenType.PC, "Ada");
        refused(() -> dice.roll(alice, sessionId, forEachPc("d20", false, mapId)),
                HttpStatus.FORBIDDEN, "Only the game master");
        assertThat(rollsSeenBy(gm)).isEmpty();
    }

    private UUID token(UUID mapId, TokenType type, String label) {
        return tokenCommands.addToken(gm, sessionId, mapId,
                Dtos.addToken(type, label, null, 35, 35, "#ff0000", null, null)).token().id();
    }

    @Test
    void diceThatCannotBeReadAreRefused() {
        refused(() -> dice.roll(alice, sessionId, ordinary("2d6, 2", false)), HttpStatus.BAD_REQUEST, "Unexpected ','");
        refused(() -> dice.roll(alice, sessionId, ordinary(null, false)), HttpStatus.BAD_REQUEST, "Enter dice");
        assertThat(rollsSeenBy(gm)).isEmpty();
    }

    @Test
    void onlyParticipantsRoll() {
        ParticipantPrincipal stranger = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        refused(() -> dice.roll(stranger, sessionId, ordinary("d6", false)), HttpStatus.FORBIDDEN, "Not a participant");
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
