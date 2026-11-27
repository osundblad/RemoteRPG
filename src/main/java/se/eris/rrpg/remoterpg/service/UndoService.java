package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.repository.CampaignStateRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Putting back what someone deleted (see {@link UndoStash}): tokens, objects, floors, notes, walls and drawings.
 */
@Service
@Transactional
public class UndoService {

    private final BoardAccess access;
    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final GameSessionRepository sessions;
    private final WallRepository walls;
    private final NoteRepository notes;
    private final MapObjectRepository objects;
    private final MapFloorRepository floors;
    private final FogService fog;
    private final CharacterSheets sheets;
    private final CampaignStateRepository states;
    private final ParticipantRepository participants;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;

    public UndoService(BoardAccess access, TokenRepository tokens, StrokeRepository strokes,
                       GameSessionRepository sessions, WallRepository walls, NoteRepository notes,
                       MapObjectRepository objects, MapFloorRepository floors, FogService fog,
                       CharacterSheets sheets,
                       CampaignStateRepository states, ParticipantRepository participants, UndoStash undo,
            TokenCache tokenCache) {
        this.tokenCache = tokenCache;
        this.access = access;
        this.tokens = tokens;
        this.strokes = strokes;
        this.sessions = sessions;
        this.walls = walls;
        this.notes = notes;
        this.objects = objects;
        this.floors = floors;
        this.fog = fog;
        this.sheets = sheets;
        this.states = states;
        this.participants = participants;
        this.undo = undo;
    }

    /**
     * Puts back what the actor deleted with an undo id (see {@link UndoStash}), as it was and with its own ids: PCs
     * and NPCs with the sheets that went with them, objects, floors, notes, drawings and walls (removing again what was left
     * of a drawing or wall erased in part). Refused once it is no longer kept, when its map is gone, when the actor
     * may no longer make such changes, or when putting it back would pass a limit that adding it would (tokens, per
     * player too, objects, floors, notes, walls, drawings); the events are those of adding each thing again. What is refused
     * stays kept, to be put back once there is room, and so does what fails to be saved: it is forgotten only once it
     * is back. What the campaign deleted meanwhile is left out of it, as deleting it did on the board: states the
     * campaign no longer has, the owner of a token who has left (the token is then the GM's), and on a sheet what
     * {@link CharacterSheets#restore} leaves out.
     * <p>
     * The commands of a campaign are handled one at a time (see {@code CampaignOrder}), so a second undo of the same
     * id waits for the first, and then finds it gone.
     */
    public List<BoardEvent> restore(ParticipantPrincipal actor, UUID sessionId, RestoreCommand cmd) {
        UndoStash.Deleted kept = undo.peek(cmd.undoId(), sessionId, actor.participantId());
        UUID mapId = kept.mapId();
        access.mapFor(actor, sessionId, mapId);
        if (!kept.objects.isEmpty() || !kept.floors.isEmpty() || !kept.notes.isEmpty() || !kept.walls.isEmpty()) {
            access.gmMap(actor, sessionId, mapId);
        }
        if (!kept.strokes.isEmpty() || !kept.addedStrokes.isEmpty()) {
            access.requireMayDraw(actor, sessionId, mapId);
        }
        // What is still gone: the rest was put back some other way, or is there again. A piece of a drawing or
        // wall that was itself erased by the same deletion stays gone: what it was cut from comes back.
        List<Token> backTokens = kept.tokens.stream().filter(t -> !tokens.existsById(t.getId())).toList();
        List<MapObject> backObjects = kept.objects.stream().filter(o -> !objects.existsById(o.getId())).toList();
        List<MapFloor> backFloors = kept.floors.stream().filter(f -> !floors.existsById(f.getId())).toList();
        List<Note> backNotes = kept.notes.stream().filter(n -> !notes.existsById(n.getId())).toList();
        List<Wall> backWalls = kept.walls.stream()
                .filter(w -> !kept.addedWalls.contains(w.getId()) && !walls.existsById(w.getId())).toList();
        List<Stroke> backStrokes = kept.strokes.stream()
                .filter(st -> !kept.addedStrokes.contains(st.getId()) && !strokes.existsById(st.getId())).toList();
        List<Stroke> piecesLeft = strokes.findAllById(kept.addedStrokes);
        long removedWalls = kept.addedWalls.stream().filter(id -> walls.findByIdAndMapId(id, mapId).isPresent()).count();
        requireRoomFor(actor, sessionId, mapId, backTokens, backObjects.size(), backNotes.size(),
                backWalls.size() - removedWalls, backStrokes, piecesLeft);
        FloorCommands.requireRoom(floors, mapId, backFloors, null);
        forgetOnceSaved(cmd.undoId(), kept);

        List<BoardEvent> events = new ArrayList<>();
        kept.sheets.forEach(sheets::restore);
        leaveOutWhatIsGone(sessionId, backTokens);
        for (Token token : backTokens) {
            // its sheet, if it comes back too, is not committed yet: its description is taken from it
            kept.sheets.stream().filter(s -> s.getCharacterId().equals(token.getCharacterId())).findFirst()
                    .ifPresent(s -> token.setDescription(s.getDescription()));
            tokens.insert(token);
            events.add(BoardEvent.tokenAdded(mapId, tokenCache.dto(token)));
        }
        for (MapObject object : backObjects) {
            objects.insert(object);
            events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(object)));
        }
        for (MapFloor floor : backFloors) {
            floors.insert(floor);
            events.add(BoardEvent.floorAdded(mapId, FloorDto.from(floor)));
        }
        for (Note note : backNotes) {
            notes.insert(note);
            events.add(BoardEvent.noteAdded(mapId, NoteDto.from(note)));
        }
        for (UUID added : kept.addedWalls) {
            walls.findByIdAndMapId(added, mapId).ifPresent(wall -> {
                walls.delete(wall);
                events.add(BoardEvent.wallRemoved(mapId, wall.getId()));
            });
        }
        for (Wall wall : backWalls) {
            walls.insert(wall);
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(wall)));
        }
        for (Stroke piece : piecesLeft) {
            strokes.delete(piece);
            events.add(BoardEvent.strokeErased(mapId, piece.getId()));
        }
        for (Stroke stroke : backStrokes) {
            strokes.insert(stroke);
            events.add(BoardEvent.strokeAdded(mapId, StrokeDto.from(stroke)));
        }
        boolean vision = kept.tokens.stream().anyMatch(Token::affectsVision)
                || !kept.walls.isEmpty() || !kept.addedWalls.isEmpty()
                || kept.objects.stream().anyMatch(MapObject::affectsVision);
        if (vision) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /** Forgets what is put back once the transaction has saved it. When it fails instead, it stays kept, for a later undo. */
    private void forgetOnceSaved(UUID undoId, UndoStash.Deleted kept) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_COMMITTED) {
                    undo.forget(undoId, kept);
                }
            }
        });
    }

    /**
     * Takes out of the tokens put back what was deleted while they were kept, as deleting it did on the tokens on the
     * board (see {@link CampaignStates#update} and {@link SessionService#removeParticipant}): states the campaign no
     * longer has, and an owner who is no longer in it. A PC whose character still has tokens on the board goes to
     * whoever controls them, as the GM may have given the character to someone else meanwhile.
     */
    private void leaveOutWhatIsGone(UUID sessionId, List<Token> backTokens) {
        if (backTokens.isEmpty()) {
            return;
        }
        Set<UUID> campaignStates = states.findBySessionIdOrderBySortOrder(sessionId).stream()
                .map(CampaignState::getId).collect(Collectors.toSet());
        Set<UUID> members = participants.findBySessionIdOrderByCreatedAt(sessionId).stream()
                .map(Participant::getId).collect(Collectors.toSet());
        for (Token token : backTokens) {
            token.getStates().removeIf(state -> !campaignStates.contains(state.getStateId()));
            if (token.getOwnerParticipantId() != null && !members.contains(token.getOwnerParticipantId())) {
                token.setOwnerParticipantId(null);
            }
            if (token.getType() == TokenType.PC) {
                // A player controls the character: a PC put back is whoever's its tokens still on the board are
                tokens.findByCharacterId(token.getCharacterId()).stream()
                        .filter(other -> other.getSessionId().equals(sessionId) && other.getType() == TokenType.PC)
                        .findFirst()
                        .ifPresent(other -> token.setOwnerParticipantId(other.getOwnerParticipantId()));
            }
        }
    }

    /**
     * Refuses putting things back that adding them would be refused for: a player putting back tokens while players may
     * not add tokens, or past their own limit; and any limit of the map.
     */
    private void requireRoomFor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, List<Token> backTokens,
                                long backObjects, long backNotes, long moreWalls, List<Stroke> backStrokes,
                                List<Stroke> piecesLeft) {
        if (!backTokens.isEmpty()) {
            if (!actor.isGm()) {
                boolean allowed = sessions.findById(sessionId).map(s -> s.getRules().playersAddTokens())
                        .orElse(false);
                if (!allowed) {
                    throw Errors.forbidden("The game master has not allowed players to add tokens");
                }
                long mine = backTokens.stream()
                        .filter(t -> actor.participantId().equals(t.getOwnerParticipantId())).count();
                if (tokens.countByMapIdAndOwnerParticipantId(mapId, actor.participantId()) + mine
                        > MAX_TOKENS_PER_PLAYER) {
                    throw Errors.badRequest("You can have at most " + MAX_TOKENS_PER_PLAYER + " tokens");
                }
            }
            if (tokens.countByMapId(mapId) + backTokens.size() > MAX_TOKENS_PER_MAP) {
                throw Errors.badRequest("Too many tokens");
            }
        }
        if (backObjects > 0 && objects.countByMapId(mapId) + backObjects > MAX_OBJECTS_PER_MAP) {
            throw Errors.badRequest("Too many objects");
        }
        if (backNotes > 0 && notes.countByMapId(mapId) + backNotes > MAX_NOTES_PER_MAP) {
            throw Errors.badRequest("Too many notes");
        }
        if (moreWalls > 0 && walls.countByMapId(mapId) + moreWalls > MAX_WALLS_PER_MAP) {
            throw Errors.badRequest("Too many walls");
        }
        if (!backStrokes.isEmpty()) {
            long more = backStrokes.size() - piecesLeft.size();
            if (more > 0 && strokes.countByMapId(mapId) + more > MAX_STROKES_PER_MAP) {
                throw Errors.badRequest("Too many strokes; clear the drawing first");
            }
            long playerDrawn = backStrokes.stream().filter(Stroke::isPlayerDrawn).count()
                    - piecesLeft.stream().filter(Stroke::isPlayerDrawn).count();
            if (playerDrawn > 0
                    && strokes.countByMapIdAndPlayerDrawnTrue(mapId) + playerDrawn > MAX_PLAYER_STROKES_PER_MAP) {
                throw Errors.badRequest("Too many player drawings; clear them first");
            }
        }
    }
}
