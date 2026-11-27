package se.eris.rrpg.remoterpg;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.WallCommands;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * What the board's commands refuse, and why: commands missing what they act on, values out of range, and the most
 * of anything a map may hold, which keeps one campaign from filling the database.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class BoardCommandLimitsTests {

    @Autowired
    SessionService sessions;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    TurnTracker turns;
    @Autowired
    MapService maps;
    @Autowired
    TokenRepository tokens;
    @Autowired
    MapObjectRepository objects;

    ParticipantPrincipal gm;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo info = sessions.create(new CreateSessionRequest("Limits campaign", "GM"));
        sessionId = info.sessionId();
        gm = new ParticipantPrincipal(info.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
    }

    /** Asserts that the command is refused as a bad request, saying {@code why}. */
    private static void refused(ThrowingCallable command, String why) {
        assertThatThrownBy(command)
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST))
                .hasMessageContaining(why);
    }

    private AddTokenCommand npc(String label) {
        return new AddTokenCommand(TokenType.NPC, label, null, 70, 70, "#00ff00", null, null);
    }

    @Nested
    class Tokens {

        @Test
        void needATypeAndAnImageOfTheCampaign_andALabelOfOneTo50Characters() {
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId,
                    new AddTokenCommand(null, "Orc", null, 70, 70, "#00ff00", null, null)), "Token type is required");
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId,
                    new AddTokenCommand(TokenType.NPC, "Orc", null, 70, 70, "#00ff00", null, UUID.randomUUID())),
                    "Unknown image");
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId, npc("  ")), "Token label must be 1-50 characters");
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId, npc("x".repeat(51))),
                    "Token label must be 1-50 characters");
            assertThat(tokenCommands.addToken(gm, sessionId, mapId, npc("x".repeat(50))).token().label()).hasSize(50);
        }

        @Test
        void areNamedByEveryCommandOnOne() {
            String why = "Token id is required";
            refused(() -> tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(null, 0, 0, 0.0, true)), why);
            refused(() -> tokenCommands.assignOwner(gm, sessionId, mapId, new AssignOwnerCommand(null, null)), why);
            refused(() -> tokenCommands.updateToken(gm, sessionId, mapId, new UpdateTokenCommand(null, "Orc", "#000000", null)), why);
            refused(() -> tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(null, null)), why);
            refused(() -> tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(null, true)), why);
            refused(() -> tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(null, 6)), why);
        }

        @ParameterizedTest
        @ValueSource(ints = {-1, 31})
        void seeFrom0To30Squares(int squares) {
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, npc("Orc")).token().id();

            refused(() -> tokenCommands.setVision(gm, sessionId, mapId, new SetVisionCommand(orc, squares)),
                    "Vision must be between 0 and 30 squares");
        }

        @Test
        void areAtMost500OnAMap_addedOrCopied() {
            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
            UUID pip = tokenCommands.addToken(gm, sessionId, cave, npc("Pip")).token().id();
            tokens.saveAll(IntStream.range(0, 500)
                    .mapToObj(i -> new Token(sessionId, mapId, TokenType.NPC, "Rat " + i, 70, 70, "#777777", null, null))
                    .toList());

            refused(() -> tokenCommands.addToken(gm, sessionId, mapId, npc("Orc")), "Too many tokens");
            refused(() -> tokenCommands.copyTokens(gm, sessionId, mapId,
                    new CopyTokensCommand(List.of(pip), 140, 140, null)), "Too many tokens");
        }
    }

    @Nested
    class Notes {

        @Test
        void areNamedByEveryCommandOnOne() {
            String why = "Note id is required";
            refused(() -> noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(null, "Crypt", 0, 0)), why);
            refused(() -> noteCommands.moveNote(gm, sessionId, mapId, new MoveNoteCommand(null, 0, 0, true)), why);
            refused(() -> noteCommands.updateNote(gm, sessionId, mapId,
                    new UpdateNoteCommand(null, "Crypt", "", "", false)), why);
            refused(() -> noteCommands.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(null, null)), why);
        }

        @Test
        void areAtMost200OnAMap() {
            for (int i = 0; i < 200; i++) {
                noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Note " + i, 0, 0));
            }

            refused(() -> noteCommands.addNote(gm, sessionId, mapId,
                    new AddNoteCommand(UUID.randomUUID(), "One more", 0, 0)), "Too many notes");
        }
    }

    @Nested
    class Walls {

        @Test
        void needAKind_andANewIdWhenTheyBringOne() {
            refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 0, 70, 0, null, null, null)), "Wall kind is required");
            UUID id = UUID.randomUUID();
            wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 70, 0, WallKind.WALL, null, id));

            refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 70, 70, 70, WallKind.WALL, null, id)), "A wall with that id exists");
        }

        @Test
        void areAddedAllOrNone_refusingAChainWithAGap() {
            List<AddWallsCommand.WallSegment> chain = new ArrayList<>();
            chain.add(new AddWallsCommand.WallSegment(0, 0, 70, 0));
            chain.add(null);

            refused(() -> wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(chain, WallKind.WALL, null)),
                    "Wall is required");
            assertThat(snapshots.snapshot(gm, sessionId).maps().getFirst().walls()).isEmpty();
        }

        @Test
        void areNamedByTheCommandsOnOne() {
            String why = "Wall id is required";
            refused(() -> wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(null, null)), why);
            refused(() -> wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(null, null)), why);
        }

        @Test
        void areAtMost2000OnAMap_addedOneByOneOrInChains() {
            for (int chain = 0; chain < 16; chain++) {
                int y = chain * 10;
                List<AddWallsCommand.WallSegment> segments = IntStream.range(0, chain < 15 ? 128 : 80)
                        .mapToObj(i -> new AddWallsCommand.WallSegment(i * 10, y, i * 10 + 10, y))
                        .toList();
                wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(segments, WallKind.WALL, null));
            }

            refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 500, 70, 500, WallKind.WALL, null, null)), "Too many walls");
            refused(() -> wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(
                    List.of(new AddWallsCommand.WallSegment(0, 500, 70, 500)), WallKind.WALL, null)), "Too many walls");
        }
    }

    @Nested
    class Objects {

        private AddObjectCommand chair() {
            return new AddObjectCommand("Chair", null, 70, 70, 1, 1, false, "#8b4513", null);
        }

        @Test
        void areNamedWhenMoved_andTurnedOnlyByAFiniteAngle() {
            UUID chair = objectCommands.addObject(gm, sessionId, mapId, chair()).object().id();

            refused(() -> objectCommands.moveObject(gm, sessionId, mapId,
                    new MoveObjectCommand(null, 0, 0, 0, true)), "Object id is required");
            refused(() -> objectCommands.moveObject(gm, sessionId, mapId,
                    new MoveObjectCommand(chair, 0, 0, Double.NaN, true)), "Rotation out of range");
            refused(() -> objectCommands.removeObject(gm, sessionId, mapId,
                    new RemoveObjectCommand(null, null)), "Object id is required");
        }

        @Test
        void areAtMost500OnAMap_addedOrDuplicated() {
            objects.saveAll(IntStream.range(0, 500)
                    .mapToObj(i -> new MapObject(sessionId, mapId, "Crate " + i, null, 70, 70, 1, 1, i))
                    .toList());
            UUID crate = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).getFirst().getId();

            refused(() -> objectCommands.addObject(gm, sessionId, mapId, chair()), "Too many objects");
            refused(() -> objectCommands.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(crate, null)),
                    "Too many objects");
        }
    }

    @Nested
    class Turns {

        @Test
        void needTheSettingsThatChange() {
            refused(() -> turns.setTurnsEnabled(gm, sessionId, mapId, null), "Turns setting is required");
            refused(() -> turns.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(null, null)),
                    "States setting is required");
        }

        @Test
        void sayNothingNewWhenSwitchedToWhatTheyAre() {
            turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));

            assertThat(turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true)))
                    .singleElement()
                    .satisfies(event -> assertThat(event.map().turnsEnabled()).isTrue());
        }

        @ParameterizedTest
        @ValueSource(ints = {0, 10_000})
        void countFrom1To9999(int turn) {
            turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));

            refused(() -> turns.setTurn(gm, sessionId, mapId, new SetTurnCommand(turn)),
                    "Turn must be between 1 and 9999");
        }

        @Test
        void nameTheTokenThatActedOrIsInAState() {
            turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
            turns.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));

            refused(() -> turns.setActed(gm, sessionId, mapId, new SetActedCommand(null, true)), "Token id is required");
            refused(() -> turns.setTurn(gm, sessionId, mapId, null), "Turn is required");
            refused(() -> turns.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(null, null, true, null)),
                    "Token and state are required");
        }
    }
}
