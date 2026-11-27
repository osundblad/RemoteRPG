package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CampaignStatDto;
import se.eris.rrpg.remoterpg.dto.CampaignStateDto;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPieceCommand;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.HitLocationDto;
import se.eris.rrpg.remoterpg.dto.HitLocationTableDto;
import se.eris.rrpg.remoterpg.dto.HitPointsDto;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.MapBoardDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.GearDto;
import se.eris.rrpg.remoterpg.dto.SheetInput;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.dto.TokenStateDto;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatesRequest;
import se.eris.rrpg.remoterpg.dto.UpdateCampaignStatsRequest;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.repository.CharacterSheetRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardValidation;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignStates;
import se.eris.rrpg.remoterpg.service.CampaignStats;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.HitLocations;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/**
 * Undo: what is deleted with an undo id is kept, and its deleter puts it back as it was, with its own ids; drawings
 * and walls made with the client's ids can be erased again by them.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class UndoTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokenCommands;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    NoteCommands noteCommands;
    @Autowired
    ObjectCommands objectCommands;
    @Autowired
    WallCommands wallCommands;
    @Autowired
    DrawingCommands drawingCommands;
    @Autowired
    UndoService undoService;
    @Autowired
    CharacterSheets characterSheets;
    @Autowired
    ImageService images;
    @Autowired
    TurnTracker turnTracker;
    @Autowired
    CampaignStates campaignStates;
    @Autowired
    CampaignStats campaignStats;
    @Autowired
    HitLocations hitLocations;
    @Autowired
    CharacterSheetRepository sheetRepository;
    @Autowired
    PlatformTransactionManager transactions;

    ParticipantPrincipal gm;
    ParticipantPrincipal player;
    UUID sessionId;
    UUID mapId;

    @BeforeEach
    void setUp() {
        SessionInfo gmInfo = sessions.create(new CreateSessionRequest("Undo campaign", "GM"));
        sessionId = gmInfo.sessionId();
        gm = new ParticipantPrincipal(gmInfo.participantId(), sessionId, Role.GM);
        mapId = snapshots.snapshot(gm, sessionId).maps().getFirst().id();
        SessionInfo info = members.join(new JoinSessionRequest(gmInfo.joinCode(), "Alice", null)).info();
        player = new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    private MapBoardDto map() {
        return snapshots.snapshot(gm, sessionId).maps().stream().filter(m -> m.id().equals(mapId)).findFirst()
                .orElseThrow();
    }

    private List<BoardEvent> restore(ParticipantPrincipal who, UUID undoId) {
        return undoService.restore(who, sessionId, new RestoreCommand(undoId));
    }

    @Nested
    class Tokens {

        @Test
        void putsBackADeletedNpcWithItsIdAndTheSheetThatWentWithIt() {
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc", "A smelly orc",
                    70, 140, "#00ff00", null, null, new SheetInput(Map.of(), Map.of("Dodge", 30),
                    new SheetInput.Hp(12, Map.of()), null, null,
                    List.of(new SheetInput.Gear("Hide", true, 2, null, null, null)),
                    List.of(new SheetInput.Gear("Club", false, null, null, null, null, "1D6", 8, 5)), null)))
                    .token().id();
            UUID undoId = UUID.randomUUID();

            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc, undoId));
            assertThat(map().tokens()).isEmpty();

            List<BoardEvent> events = restore(gm, undoId);

            assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.TOKEN_ADDED);
            TokenDto back = map().tokens().getFirst();
            assertThat(back.id()).isEqualTo(orc);
            assertThat(back.label()).isEqualTo("Orc");
            assertThat(back.x()).isEqualTo(70);
            assertThat(back.y()).isEqualTo(140);
            assertThat(characterSheets.get(gm, sessionId, orc).description()).isEqualTo("A smelly orc");
            assertThat(characterSheets.get(gm, sessionId, orc).total().max()).isEqualTo(12);
            // the gear and the skills, kept in the sheet's data, come back with it
            assertThat(characterSheets.get(gm, sessionId, orc).skills()).extracting(CharacterSheetDto.Skill::name)
                    .containsExactly("Dodge");
            assertThat(characterSheets.get(gm, sessionId, orc).gear())
                    .extracting(GearDto::name, GearDto::active, GearDto::durability)
                    .containsExactly(org.assertj.core.groups.Tuple.tuple("Hide", true, null),
                            org.assertj.core.groups.Tuple.tuple("Club", false, 5));
        }

        @Test
        void putsBackAPlayersOwnPcForThemButNotForAnybodyElse() {
            boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
            UUID pc = tokenCommands.addToken(player, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Pip", null, 10, 10,
                    "#ff0000", null, null)).token().id();
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(pc, undoId));

            assertThatThrownBy(() -> restore(gm, undoId))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Only the one who deleted it");

            restore(player, undoId);
            assertThat(map().tokens()).extracting(TokenDto::id).containsExactly(pc);
            assertThat(map().tokens().getFirst().ownerParticipantId()).isEqualTo(player.participantId());
        }

        @Test
        void isPutBackOnceAndKeepsNothingWithoutAnUndoId() {
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc", null, 0, 0,
                    "#00ff00", null, null)).token().id();
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc, undoId));
            restore(gm, undoId);

            assertThatThrownBy(() -> restore(gm, undoId))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Too late to undo");

            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc));
            assertThatThrownBy(() -> restore(gm, UUID.randomUUID())).isInstanceOf(ResponseStatusException.class);
        }
    }

    /**
     * Putting back later: what the campaign deleted while something was kept, and which it refers to, is left out of
     * it, as deleting it did on the board; an undo that fails keeps what it was putting back, for a later undo.
     */
    @Nested
    class Later {

        private CampaignStateDto state(int index) {
            return snapshots.snapshot(gm, sessionId).states().get(index);
        }

        private void setState(UUID token, CampaignStateDto state) {
            turnTracker.setTokenState(gm, sessionId, mapId, new SetTokenStateCommand(token, state.id(), true, null));
        }

        @Test
        void leavesOutTheStatesTheCampaignNoLongerHas() {
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));
            CampaignStateDto stunned = state(0);
            CampaignStateDto prone = state(1);
            UUID orc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Orc", null, 0, 0,
                    "#00ff00", null, null)).token().id();
            setState(orc, stunned);
            setState(orc, prone);
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(orc, undoId));
            List<CampaignStateDto> states = snapshots.snapshot(gm, sessionId).states();
            campaignStates.update(gm, sessionId, new UpdateCampaignStatesRequest(states.subList(1, states.size())));

            restore(gm, undoId);

            assertThat(map().tokens()).extracting(TokenDto::id).containsExactly(orc);
            assertThat(map().tokens().getFirst().states()).extracting(TokenStateDto::stateId)
                    .containsExactly(prone.id());
        }

        @Test
        void putsBackAPlayersPcAsTheGmsOnceThePlayerHasBeenRemoved() {
            UUID pc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Pip", null, 10, 10,
                    "#ff0000", player.participantId(), null)).token().id();
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(pc, undoId));
            members.removeParticipant(gm, sessionId, player.participantId());

            restore(gm, undoId);

            assertThat(map().tokens()).extracting(TokenDto::id, TokenDto::ownerParticipantId)
                    .containsExactly(tuple(pc, null));
        }

        @Test
        void putsBackASheetWithoutTheStatsAndTheHitLocationTableTheCampaignNoLongerHas() {
            HitLocationTableDto humanoid = snapshots.snapshot(gm, sessionId).hitPoints().defaultTable();
            HitLocationTableDto beast = new HitLocationTableDto(null, "Beast", 6, List.of(
                    new HitLocationDto(null, "Hind legs", 1, 3, null, 1), new HitLocationDto(null, "Head", 4, 6, null, 2)),
                    new HitLocationDto.Box(0, 0, 1, 1));
            hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, List.of(humanoid, beast), false, false));
            UUID wolf = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.NPC, "Wolf", null, 35,
                    35, "#777777", null, null, new SheetInput(Map.of("STR", 13, "CON", 14), Map.of(),
                    new SheetInput.Hp(10, Map.of("2", 3), null, null, "Beast")))).token().id();
            assertThat(characterSheets.get(gm, sessionId, wolf).locations()).hasSize(1);
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(wolf, undoId));
            List<CampaignStatDto> stats = snapshots.snapshot(gm, sessionId).stats();
            campaignStats.update(gm, sessionId, new UpdateCampaignStatsRequest(
                    stats.stream().filter(s -> !s.abbreviation().equals("STR")).toList(), null, null, null));
            hitLocations.update(gm, sessionId, new HitPointsDto(true, true, true, List.of(humanoid), false, false));

            restore(gm, undoId);

            CharacterSheetDto sheet = characterSheets.get(gm, sessionId, wolf);
            assertThat(sheet.stats()).extracting(CharacterSheetDto.StatValue::value).containsExactly(14);
            assertThat(sheet.locations()).isEmpty();
            assertThat(sheet.total().max()).isEqualTo(10);
            UUID character = map().tokens().getFirst().characterId();
            assertThat(sheetRepository.findById(character).orElseThrow().getHitLocationTableId()).isNull();
        }

        @Test
        void keepsWhatFailedToBeSavedForALaterUndo() {
            turnTracker.setStatesEnabled(gm, sessionId, mapId, new StatesCommand(true, null));
            CampaignStateDto prone = state(1);
            UUID pc = tokenCommands.addToken(gm, sessionId, mapId, new AddTokenCommand(TokenType.PC, "Pip", null, 10, 10,
                    "#ff0000", player.participantId(), null, new SheetInput(Map.of("CON", 14), Map.of(),
                    new SheetInput.Hp(10, Map.of())))).token().id();
            setState(pc, prone);
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(gm, sessionId, mapId, new RemoveTokenCommand(pc, undoId));

            // Saved, and then the transaction fails: nothing is back
            new TransactionTemplate(transactions).executeWithoutResult(status -> {
                restore(gm, undoId);
                status.setRollbackOnly();
            });
            assertThat(map().tokens()).isEmpty();

            restore(gm, undoId);

            TokenDto back = map().tokens().getFirst();
            assertThat(back.id()).isEqualTo(pc);
            assertThat(back.ownerParticipantId()).isEqualTo(player.participantId());
            assertThat(back.states()).extracting(TokenStateDto::stateId).containsExactly(prone.id());
            assertThat(characterSheets.get(gm, sessionId, pc).stats()).extracting(CharacterSheetDto.StatValue::value)
                    .containsExactly(14);
            assertThatThrownBy(() -> restore(gm, undoId))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Too late to undo");
        }
    }

    /**
     * Putting back is refused where adding would be, so undoing cannot get around a limit or the game master's rules;
     * what is refused stays kept, to be put back once it may.
     */
    @Nested
    class Limits {

        private UUID addPc(String label) {
            return tokenCommands.addToken(player, sessionId, mapId, new AddTokenCommand(TokenType.PC, label, null, 10, 10,
                    "#ff0000", null, null)).token().id();
        }

        @Test
        void aPlayerCannotHaveMoreTokensThanTheirLimitByUndoing() {
            boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
            UUID undoId = UUID.randomUUID();
            for (int i = 0; i < BoardValidation.MAX_TOKENS_PER_PLAYER; i++) {
                tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(addPc("Old " + i), undoId));
            }
            List<UUID> fresh = new ArrayList<>();
            for (int i = 0; i < BoardValidation.MAX_TOKENS_PER_PLAYER; i++) {
                fresh.add(addPc("New " + i));
            }

            assertThatThrownBy(() -> restore(player, undoId))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("at most");
            assertThat(map().tokens()).hasSize(BoardValidation.MAX_TOKENS_PER_PLAYER);

            fresh.forEach(id -> tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(id)));
            restore(player, undoId); // still kept after the refusal
            assertThat(map().tokens()).hasSize(BoardValidation.MAX_TOKENS_PER_PLAYER)
                    .allSatisfy(t -> assertThat(t.label()).startsWith("Old"));
        }

        @Test
        void aPlayerCannotPutBackTokensOnceTheGmNoLongerLetsPlayersAddThem() {
            boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
            UUID pc = addPc("Pip");
            UUID undoId = UUID.randomUUID();
            tokenCommands.removeToken(player, sessionId, mapId, new RemoveTokenCommand(pc, undoId));
            boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, false));

            assertThatThrownBy(() -> restore(player, undoId))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("not allowed players to add");
            assertThat(map().tokens()).isEmpty();

            boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, true, false));
            restore(player, undoId);
            assertThat(map().tokens()).extracting(TokenDto::id).containsExactly(pc);
        }

        /** Draw, clear with an undo, draw again, put back, and again: the drawings would grow without end. */
        @Test
        void aPlayerCannotDrawMoreThanTheirLimitByClearingAndUndoing() {
            boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, true));
            for (int i = 0; i < BoardValidation.MAX_PLAYER_STROKES_PER_MAP; i++) {
                drawingCommands.addStroke(player, sessionId, mapId, new AddStrokeCommand("#000000", 2, List.of(0.0, (double) i, 10.0, (double) i)));
            }
            UUID undoId = UUID.randomUUID();
            drawingCommands.clearMyStrokes(player, sessionId, mapId, undoId);
            drawingCommands.addStroke(player, sessionId, mapId, new AddStrokeCommand("#000000", 2, List.of(0.0, 0.0, 5.0, 5.0)));

            assertThatThrownBy(() -> restore(player, undoId))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Too many player drawings");
            assertThat(map().strokes()).hasSize(1);

            drawingCommands.clearMyStrokes(player, sessionId, mapId, null);
            restore(player, undoId);
            assertThat(map().strokes()).hasSize(BoardValidation.MAX_PLAYER_STROKES_PER_MAP);
        }

        @Test
        void aMapCannotHaveMoreNotesThanItsLimitByUndoing() {
            UUID undoId = UUID.randomUUID();
            UUID note = noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Kept", 10, 10)).note().id();
            noteCommands.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(note, undoId));
            for (int i = 0; i < BoardValidation.MAX_NOTES_PER_MAP; i++) {
                noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(UUID.randomUUID(), "Note " + i, 10, i));
            }

            assertThatThrownBy(() -> restore(gm, undoId))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Too many notes");
        }
    }

    @Test
    void putsBackObjectsDeletedTogetherTogether() {
        UUID table = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Table", null, 140, 175, 2, 1, false,
                null, "A sturdy table")).object().id();
        UUID well = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Well", null, 350, 175, 1.5, 1.5, true,
                null, null)).object().id();
        UUID undoId = UUID.randomUUID();
        objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(table, undoId));
        objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(well, undoId));
        assertThat(map().objects()).isEmpty();

        restore(gm, undoId);

        assertThat(map().objects()).extracting(MapObjectDto::id).containsExactlyInAnyOrder(table, well);
        assertThat(map().objects()).extracting(MapObjectDto::description).contains("A sturdy table");
    }

    @Test
    void putsBackAnObjectWithItsPictureOverTheTokens() {
        UUID crown = images.store(gm, sessionId, TestImages.png("Crown.png"), ImageType.OBJECT);
        UUID oak = objectCommands.addObject(gm, sessionId, mapId, new AddObjectCommand("Oak", null, 140, 175, 3, 3, true,
                null, null)).object().id();
        objectCommands.updateObject(gm, sessionId, mapId, new UpdateObjectCommand(oak, "Oak", null, 3, 3, false, false,
                false, true, null, null, null, null, crown, null));
        UUID undoId = UUID.randomUUID();
        objectCommands.removeObject(gm, sessionId, mapId, new RemoveObjectCommand(oak, undoId));

        restore(gm, undoId);

        assertThat(map().objects()).singleElement().extracting(MapObjectDto::overheadImageId).isEqualTo(crown);
    }

    @Test
    void putsBackANoteWithEverythingInIt() {
        UUID note = UUID.randomUUID();
        noteCommands.addNote(gm, sessionId, mapId, new AddNoteCommand(note, "Secret door", 40, 60));
        noteCommands.moveNote(gm, sessionId, mapId, new MoveNoteCommand(note, 140, 160, true));
        noteCommands.updateNote(gm, sessionId, mapId,
                new UpdateNoteCommand(note, "Secret door", "A draught", "Behind the shelf", true));
        UUID undoId = UUID.randomUUID();
        noteCommands.removeNote(gm, sessionId, mapId, new RemoveNoteCommand(note, undoId));
        assertThat(map().notes()).isEmpty();

        restore(gm, undoId);

        assertThat(map().notes()).containsExactly(
                new NoteDto(note, "Secret door", "A draught", "Behind the shelf", 140, 160, true));
    }

    @Nested
    class Drawings {

        @Test
        void takesTheClientsIdForANewDrawingAndRefusesOneInUse() {
            UUID id = UUID.randomUUID();
            List<Double> points = List.of(0.0, 0.0, 10.0, 10.0);
            BoardEvent added = drawingCommands.addStroke(gm, sessionId, mapId,
                    new AddStrokeCommand("#000000", 2, points, null, id));
            assertThat(added.stroke().id()).isEqualTo(id);

            assertThatThrownBy(() -> drawingCommands.addStroke(gm, sessionId, mapId,
                    new AddStrokeCommand("#000000", 2, points, null, id)))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("exists");
        }

        @Test
        void putsBackErasedAndClearedDrawings() {
            UUID first = drawingCommands.addStroke(gm, sessionId, mapId,
                    new AddStrokeCommand("#000000", 2, List.of(0.0, 0.0, 10.0, 10.0))).stroke().id();
            UUID second = drawingCommands.addStroke(gm, sessionId, mapId,
                    new AddStrokeCommand("#ff0000", 3, List.of(5.0, 5.0, 20.0, 20.0))).stroke().id();
            UUID erase = UUID.randomUUID();
            drawingCommands.eraseStroke(gm, sessionId, mapId, new EraseStrokeCommand(first, erase));
            restore(gm, erase);
            assertThat(map().strokes()).extracting(StrokeDto::id).containsExactlyInAnyOrder(first, second);

            UUID clear = UUID.randomUUID();
            drawingCommands.clearStrokes(gm, sessionId, mapId, clear);
            assertThat(map().strokes()).isEmpty();
            List<BoardEvent> events = restore(gm, clear);
            assertThat(events).extracting(BoardEvent::type).containsOnly(EventType.STROKE_ADDED);
            assertThat(map().strokes()).extracting(StrokeDto::id).containsExactlyInAnyOrder(first, second);
            assertThat(map().strokes()).filteredOn(s -> s.id().equals(second)).first()
                    .satisfies(s -> assertThat(s.color()).isEqualTo("#ff0000"));
        }

        @Test
        void keepsPlayersFromErasingTheGmsDrawingsAsBefore() {
            boardSettings.updateSettings(gm, sessionId, new SessionSettings(false, false, true));
            UUID gms = drawingCommands.addStroke(gm, sessionId, mapId,
                    new AddStrokeCommand("#000000", 2, List.of(0.0, 0.0, 10.0, 10.0))).stroke().id();
            assertThatThrownBy(() -> drawingCommands.eraseStroke(player, sessionId, mapId,
                    new EraseStrokeCommand(gms, UUID.randomUUID())))
                    .isInstanceOf(ResponseStatusException.class).hasMessageContaining("Players can only erase");
            assertThat(map().strokes()).hasSize(1);
        }
    }

    @Nested
    class Walls {

        @Test
        void takesTheClientsIdsForNewWalls() {
            UUID one = UUID.randomUUID();
            UUID two = UUID.randomUUID();
            wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 70, 0, WallKind.WALL, null, one));
            wallCommands.addWalls(gm, sessionId, mapId, new AddWallsCommand(
                    List.of(new AddWallsCommand.WallSegment(0, 70, 70, 70, two)), WallKind.WALL, null));

            assertThat(map().walls()).extracting(WallDto::id).containsExactlyInAnyOrder(one, two);
        }

        @Test
        void putsBackARemovedWallAsItWas() {
            UUID door = wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 0, 70, 0, WallKind.DOOR, "#8b4513")).wall().id();
            UUID undoId = UUID.randomUUID();
            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(door, undoId));

            restore(gm, undoId);

            WallDto back = map().walls().getFirst();
            assertThat(back.id()).isEqualTo(door);
            assertThat(back.kind()).isEqualTo(WallKind.DOOR);
            assertThat(back.color()).isEqualTo("#8b4513");
        }

        @Test
        void putsBackAWallErasedInPartRemovingWhatWasLeftOfIt() {
            UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 0, 700, 0, WallKind.WALL)).wall().id();
            wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(350, -70, 350, 70, WallKind.WALL));
            UUID undoId = UUID.randomUUID();
            wallCommands.eraseWallPiece(gm, sessionId, mapId, new EraseWallPieceCommand(wall, 500, 0, undoId));
            // The crossing wall, and what is left of the long one up to it.
            assertThat(map().walls()).hasSize(2).extracting(WallDto::id).doesNotContain(wall);

            List<BoardEvent> events = restore(gm, undoId);

            assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.WALL_REMOVED,
                    EventType.WALL_ADDED);
            assertThat(map().walls()).hasSize(2);
            assertThat(map().walls()).extracting(WallDto::id).contains(wall);
        }

        @Test
        void putsBackEveryWallASweepErasedPartsOf() {
            UUID across = wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 0, 700, 0, WallKind.WALL)).wall().id();
            UUID down = wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(350, -70, 350, 70, WallKind.WALL)).wall().id();
            UUID undoId = UUID.randomUUID();
            wallCommands.eraseWallParts(gm, sessionId, mapId, new EraseWallPartsCommand(List.of(
                    new EraseWallPartsCommand.Part(across, List.of(new EraseWallPartsCommand.Span(0.4, 0.6))),
                    new EraseWallPartsCommand.Part(down, List.of(new EraseWallPartsCommand.Span(0, 1)))), undoId));
            assertThat(map().walls()).hasSize(2).extracting(WallDto::id).doesNotContain(across, down);

            restore(gm, undoId);

            assertThat(map().walls()).extracting(WallDto::id).containsExactlyInAnyOrder(across, down);
        }

        /** A sweep with Shift over several stretches of one wall erases a piece of what it left itself. */
        @Test
        void putsBackOnlyTheWallWhenASweepErasedItsOwnPiecesToo() {
            UUID wall = wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(0, 0, 700, 0, WallKind.WALL)).wall().id();
            UUID left = wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(210, -70, 210, 70, WallKind.WALL)).wall().id();
            UUID right = wallCommands.addWall(gm, sessionId, mapId,
                    new AddWallCommand(490, -70, 490, 70, WallKind.WALL)).wall().id();
            UUID undoId = UUID.randomUUID();
            wallCommands.eraseWallPiece(gm, sessionId, mapId, new EraseWallPieceCommand(wall, 600, 0, undoId));
            UUID rest = map().walls().stream().map(WallDto::id)
                    .filter(id -> !id.equals(left) && !id.equals(right)).findFirst().orElseThrow();
            wallCommands.eraseWallPiece(gm, sessionId, mapId, new EraseWallPieceCommand(rest, 100, 0, undoId));

            restore(gm, undoId);

            assertThat(map().walls()).extracting(WallDto::id).containsExactlyInAnyOrder(wall, left, right);
        }

        @Test
        void areOnlyPutBackForTheGm() {
            UUID wall = wallCommands.addWall(gm, sessionId, mapId, new AddWallCommand(0, 0, 70, 0, WallKind.WALL))
                    .wall().id();
            UUID undoId = UUID.randomUUID();
            wallCommands.removeWall(gm, sessionId, mapId, new WallIdCommand(wall, undoId));

            assertThatThrownBy(() -> restore(player, undoId)).isInstanceOf(ResponseStatusException.class);
            assertThat(map().walls()).isEmpty();
        }
    }
}
