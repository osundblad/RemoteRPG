package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.MapObject;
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
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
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
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * What the board's commands refuse, and why: commands missing what they act on, values out of range, and the most
 * of anything a map may hold, which keeps one campaign from filling the database.
 */
@ApplicationTest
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
        TestCampaign made = TestCampaign.create(sessions, snapshots, "Limits campaign");
        sessionId = made.sessionId();
        gm = made.gm();
        mapId = made.mapId();
    }

    private AddTokenCommand npc(String label) {
        return Dtos.addToken(TokenType.NPC, label, null, 70, 70, "#00ff00", null, null);
    }

    @Nested
    class Tokens {

        @Test
        void needATypeAndAnImageOfTheCampaign_andALabelOfOneTo50Characters() {
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId,
                    Dtos.addToken(null, "Orc", null, 70, 70, "#00ff00", null, null)),
                    HttpStatus.BAD_REQUEST, "Token type is required");
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId,
                    Dtos.addToken(TokenType.NPC, "Orc", null, 70, 70, "#00ff00", null, UUID.randomUUID())),
                    HttpStatus.BAD_REQUEST, "Unknown image");
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId, npc("  ")),
                    HttpStatus.BAD_REQUEST, "Token label must be 1-50 characters");
            refused(() -> tokenCommands.addToken(gm, sessionId, mapId, npc("x".repeat(51))),
                    HttpStatus.BAD_REQUEST, "Token label must be 1-50 characters");
            assertThat(tokenCommands.addToken(gm, sessionId, mapId, npc("x".repeat(50))).token().label()).hasSize(50);
        }

        @Test
        void areNamedByEveryCommandOnOne() {
            String why = "Token id is required";
            refused(() -> tokenCommands.moveToken(gm, sessionId, mapId, new MoveTokenCommand(null, 0, 0, 0.0, true)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> tokenCommands.assignOwner(gm, sessionId, mapId, new AssignOwnerCommand(null, null)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> tokenCommands.updateToken(gm, sessionId, mapId,
                    new UpdateTokenCommand(null, "Orc", "#000000", null, null)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(null, null)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> tokenCommands.setTokenRevealed(gm, sessionId, mapId, new RevealTokenCommand(null, true)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(null, 6)),
                    HttpStatus.BAD_REQUEST, why);
        }

        @ParameterizedTest
        @ValueSource(ints = {-1, 31})
        void seeFrom0To30Squares(int squares) {
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, npc("Orc")).token().id();

            refused(() -> tokenCommands.setVision(gm, sessionId, mapId, Dtos.setVision(orc, squares)),
                    HttpStatus.BAD_REQUEST, "Vision must be between 0 and 30 squares");
        }

        @Test
        void areAtMost500OnAMap_addedOrCopied() {
            UUID cave = maps.addMap(gm, sessionId, new AddMapCommand("Cave")).map().id();
            UUID pip = tokenCommands.addToken(gm, sessionId, cave, npc("Pip")).token().id();
            tokens.saveAll(IntStream.range(0, 500)
                    .mapToObj(i -> new Token(sessionId, mapId, TokenType.NPC, "Rat " + i, 70, 70, "#777777", null, null))
                    .toList());

            refused(() -> tokenCommands.addToken(gm, sessionId, mapId, npc("Orc")),
                    HttpStatus.BAD_REQUEST, "500 tokens, the most it can have");
            refused(() -> tokenCommands.copyTokens(gm, sessionId, mapId,
                    new CopyTokensCommand(List.of(pip), 140, 140, null)), HttpStatus.BAD_REQUEST,
                    "500 tokens, the most it can have");
        }
    }

    @Nested
    class Notes {

        @Test
        void areNamedByEveryCommandOnOne() {
            String why = "Note id is required";
            refused(() -> noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(null, "Crypt", 0, 0)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> noteCommands.moveNote(gm, sessionId, mapId, new MoveNoteCommand(null, 0, 0, true)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> noteCommands.updateNote(gm, sessionId, mapId,
                    new UpdateNoteCommand(null, "Crypt", "", "", false)), HttpStatus.BAD_REQUEST, why);
            refused(() -> noteCommands.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(null, null)),
                    HttpStatus.BAD_REQUEST, why);
        }

        @Test
        void areAtMost200OnAMap() {
            for (int i = 0; i < 200; i++) {
                noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Note " + i, 0, 0));
            }

            refused(() -> noteCommands.addNote(gm, sessionId, mapId,
                    new AddNoteCommand(UUID.randomUUID(), "One more", 0, 0)), HttpStatus.BAD_REQUEST,
                    "notes, the most it can have");
        }
    }

    @Nested
    class Walls {

        @Test
        void needAKind_andANewIdWhenTheyBringOne() {
            refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 0, 70, 0, null, null, null)),
                    HttpStatus.BAD_REQUEST, "Wall kind is required");
            UUID id = UUID.randomUUID();
            wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 70, 0, WallKind.WALL, null, id));

            refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 70, 70, 70, WallKind.WALL, null, id)),
                    HttpStatus.BAD_REQUEST, "A wall with that id exists");
        }

        @Test
        void areAddedAllOrNone_refusingAChainWithAGap() {
            List<AddWallsCommand.WallSegment> chain = new ArrayList<>();
            chain.add(Dtos.wallSegment(0, 0, 70, 0));
            chain.add(null);

            refused(() -> wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(chain, WallKind.WALL, null)),
                    HttpStatus.BAD_REQUEST, "Wall is required");
            assertThat(board(snapshots, gm, sessionId).maps().getFirst().walls()).isEmpty();
        }

        @Test
        void areNamedByTheCommandsOnOne() {
            String why = "Wall id is required";
            refused(() -> wallCommands.toggleDoor(gm, sessionId, mapId, new WallIdCommand(null, null)),
                    HttpStatus.BAD_REQUEST, why);
            refused(() -> wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(null, null)),
                    HttpStatus.BAD_REQUEST, why);
        }

        @Test
        void areAtMost2000OnAMap_addedOneByOneOrInChains() {
            for (int chain = 0; chain < 16; chain++) {
                int y = chain * 10;
                List<AddWallsCommand.WallSegment> segments = IntStream.range(0, chain < 15 ? 128 : 80)
                        .mapToObj(i -> Dtos.wallSegment(i * 10, y, i * 10 + 10, y))
                        .toList();
                wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(segments, WallKind.WALL, null));
            }

            refused(() -> wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 500, 70, 500, WallKind.WALL, null, null)),
                    HttpStatus.BAD_REQUEST, "walls");
            refused(() -> wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(
                    List.of(Dtos.wallSegment(0, 500, 70, 500)), WallKind.WALL, null)),
                    HttpStatus.BAD_REQUEST, "walls");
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
                    new MoveObjectCommand(null, 0, 0, 0, true)), HttpStatus.BAD_REQUEST, "Object id is required");
            refused(() -> objectCommands.moveObject(gm, sessionId, mapId,
                    new MoveObjectCommand(chair, 0, 0, Double.NaN, true)),
                    HttpStatus.BAD_REQUEST, "Rotation out of range");
            refused(() -> objectCommands.removeObject(gm, sessionId, mapId,
                    new RemoveObjectCommand(null, null)), HttpStatus.BAD_REQUEST, "Object id is required");
        }

        @Test
        void areAtMost500OnAMap_addedOrDuplicated() {
            objects.saveAll(IntStream.range(0, 500)
                    .mapToObj(i -> new MapObject(sessionId, mapId, "Crate " + i, null, 70, 70, 1, 1, i))
                    .toList());
            UUID crate = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId).getFirst().getId();

            refused(() -> objectCommands.addObject(gm, sessionId, mapId, chair()),
                    HttpStatus.BAD_REQUEST, "objects");
            refused(() -> objectCommands.duplicateObject(gm, sessionId, mapId, new DuplicateObjectCommand(crate, null)),
                    HttpStatus.BAD_REQUEST, "objects");
        }
    }

    @Nested
    class Turns {

        @Test
        void needTheSettingsThatChange() {
            refused(() -> turns.setTurnsEnabled(gm, sessionId, mapId, null),
                    HttpStatus.BAD_REQUEST, "Turns setting is required");
            refused(() -> turns.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(null, null)),
                    HttpStatus.BAD_REQUEST, "States setting is required");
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
                    HttpStatus.BAD_REQUEST, "Turn must be between 1 and 9999");
        }

        @Test
        void nameTheTokenThatActedOrIsInAState() {
            turns.setTurnsEnabled(gm, sessionId, mapId, new TurnsCommand(true));
            turns.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));

            refused(() -> turns.setActed(gm, sessionId, mapId, new SetActedCommand(null, true)),
                    HttpStatus.BAD_REQUEST, "Token id is required");
            refused(() -> turns.setTurn(gm, sessionId, mapId, null), HttpStatus.BAD_REQUEST, "Turn is required");
            refused(() -> turns.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(null, null, true, null)),
                    HttpStatus.BAD_REQUEST, "Token and state are required");
        }
    }
}
