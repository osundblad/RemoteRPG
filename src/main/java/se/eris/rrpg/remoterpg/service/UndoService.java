package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.MapFloor;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Stairs;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.FloorDto;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.CampaignStateRepository;
import se.eris.rrpg.remoterpg.repository.MapFloorRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Putting back what someone deleted (see {@link UndoStash}): tokens, objects, floors, notes, walls and drawings, and
 * handouts and clocks, which are on no map; and a map's picture the GM replaced or removed.
 */
@Service
@Transactional
public class UndoService {

    private final BoardAccess access;
    private final TokenRepository tokens;
    private final StrokeRepository strokes;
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
    private final PlayState state;
    private final MapRoom room;
    private final HandoutCommands handouts;
    private final ClockCommands clocks;
    private final StairsCommands stairs;
    private final StairsTags tags;
    /** Whose the PCs in the parties of the travel maps are. */
    private final PartyPlayers partyPlayers;
    private final TravelParties travelParties;

    public UndoService(BoardAccess access, TokenRepository tokens, StrokeRepository strokes,
                       WallRepository walls, NoteRepository notes,
                       MapObjectRepository objects, MapFloorRepository floors, FogService fog,
                       CharacterSheets sheets,
                       CampaignStateRepository states, ParticipantRepository participants, UndoStash undo,
                       TokenCache tokenCache, PlayState state, MapRoom room, HandoutCommands handouts,
                       ClockCommands clocks, StairsCommands stairs, StairsTags tags, PartyPlayers partyPlayers,
                       TravelParties travelParties) {
        this.partyPlayers = partyPlayers;
        this.travelParties = travelParties;
        this.stairs = stairs;
        this.tags = tags;
        this.tokenCache = tokenCache;
        this.handouts = handouts;
        this.clocks = clocks;
        this.room = room.forWhatWasThere();
        this.state = state;
        this.access = access;
        this.tokens = tokens;
        this.strokes = strokes;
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
     * Puts back what the actor deleted with an undo id (see {@link UndoStash}), or takes back stairs they made or a
     * PC or NPC took: what was deleted comes back as it was and with its own ids, which nothing else gets while it
     * is kept: PCs and NPCs with the sheets that went with them, objects, floors, notes, drawings and walls (removing
     * again what was left of a drawing or wall erased in part). Refused once it is no longer kept, when its map is
     * gone, when the actor may no longer make such changes, or when putting it back would pass a limit that adding it
     * would (tokens, per player too, objects, floors, notes, walls, drawings); the events are those of adding each
     * thing again. What is refused stays kept, to be put back once there is room, and so does what fails to be saved: it is forgotten only once it
     * is back. What the campaign deleted meanwhile is left out of it, as deleting it did on the board: states the
     * campaign no longer has, the owner of a token who has left (the token is then the GM's), and on a sheet what
     * {@link CharacterSheets#restore} leaves out.
     * <p>
     * The commands of a campaign are handled one at a time (see {@code CampaignOrder}), so a second undo of the same
     * id waits for the first, and then finds it gone.
     */
    public List<BoardEvent> restore(ParticipantPrincipal actor, UUID sessionId, RestoreCommand cmd) {
        UndoStash.Deleted kept = undo.takeUp(cmd.undoId(), sessionId, actor.participantId());
        state.afterCompletion(() -> undo.release(kept));
        UUID mapId = kept.mapId();
        if (mapId == null) {
            // Handouts and clocks are on no map: the GM puts them back, while the campaign has room for them.
            List<BoardEvent> events = new ArrayList<>(handouts.putBack(actor, sessionId, kept.handouts));
            events.addAll(clocks.putBack(actor, sessionId, kept.clocks));
            forgetOnceSaved(cmd.undoId(), kept);
            return events;
        }
        UndoStash.StairsTaken taken = kept.stairsTaken;
        if (taken != null || !kept.stairsMade.isEmpty()) {
            List<BoardEvent> events = taken != null ? List.of(stairs.putBack(actor, sessionId, mapId, taken))
                    : stairs.takeAway(actor, sessionId, mapId, kept.stairsMade);
            forgetOnceSaved(cmd.undoId(), kept);
            return events;
        }
        requireMayPutBack(actor, sessionId, kept);
        GameMap map = access.anyMapFor(actor, sessionId, mapId);
        Back back = whatComesBack(map, kept);
        requireRoomFor(actor, sessionId, mapId, back);
        forgetOnceSaved(cmd.undoId(), kept);
        if (!back.tokens().isEmpty() && map.isTravel()) {
            travelParties.requireRoomAgain(map, back.tokens());
            partyPlayers.hideAmongNpcs(map, back.tokens());
        }
        Runnable partyNews = partyPlayers.news(sessionId, back.tokens());
        List<BoardEvent> events = putBack(sessionId, mapId, kept, back);
        partyNews.run();
        UndoStash.Picture picture = kept.picture;
        if (picture != null) {
            events.add(putBackPicture(access.gmMap(actor, sessionId, mapId), picture));
        }
        if (kept.affectsVision()) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /**
     * What an undo puts back, being still gone (the rest was put back some other way, or is there again), and what it
     * takes away again: the pieces left of the drawings and walls erased in part, which are still on the map.
     */
    private record Back(List<Token> tokens, List<MapObject> objects, List<MapFloor> floors, List<Note> notes,
                        List<Wall> walls, List<Wall> wallPiecesLeft, List<Stroke> strokes,
                        List<Stroke> strokePiecesLeft) {
    }

    /** Refuses the undo when the actor may no longer see its map or make such changes on it. */
    private void requireMayPutBack(ParticipantPrincipal actor, UUID sessionId, UndoStash.Deleted kept) {
        UUID mapId = kept.mapId();
        if (actor.isGm() && kept.isOfTokensAlone()) {
            access.gmAnyMap(actor, sessionId, mapId); // also who was in the parties of a travel map
            return;
        }
        access.mapFor(actor, sessionId, mapId);
        if (!kept.objects.isEmpty() || !kept.floors.isEmpty() || !kept.notes.isEmpty() || !kept.walls.isEmpty()
                || kept.picture != null) {
            access.gmMap(actor, sessionId, mapId);
        }
        if (!kept.strokes.isEmpty() || !kept.addedStrokes.isEmpty()) {
            access.requireMayDraw(actor, sessionId, mapId);
        }
    }

    /**
     * What of the kept deletion comes back. A piece of a drawing or wall that was itself erased by the same deletion
     * stays gone: what it was cut from comes back. What another campaign has is none of this one's.
     */
    private @NonNull Back whatComesBack(GameMap map, UndoStash.Deleted kept) {
        UUID mapId = kept.mapId();
        UUID sessionId = kept.sessionId;
        return new Back(
                tokensComingBack(map, kept),
                objects.stillGone(sessionId, kept.objects),
                floors.stillGone(sessionId, kept.floors),
                notes.stillGone(sessionId, kept.notes),
                walls.stillGone(sessionId, kept.walls.stream()
                        .filter(w -> !kept.addedWalls.contains(w.getId())).toList()),
                kept.addedWalls.stream().map(id -> walls.findByIdAndMapId(id, mapId)).flatMap(Optional::stream)
                        .toList(),
                strokes.stillGone(sessionId, kept.strokes.stream()
                        .filter(st -> !kept.addedStrokes.contains(st.getId())).toList()),
                kept.addedStrokes.stream().map(id -> strokes.findByIdAndMapId(id, mapId)).flatMap(Optional::stream)
                        .toList());
    }

    /**
     * The kept tokens that are still gone. In the parties of a travel map each character is there once: one that was
     * added again meanwhile does not come back beside that, and of one deleted twice under the same id the last does.
     */
    private @NonNull List<Token> tokensComingBack(GameMap map, UndoStash.Deleted kept) {
        List<Token> gone = tokens.stillGone(kept.sessionId, kept.tokens);
        if (gone.isEmpty() || !map.isTravel()) {
            return gone;
        }
        Map<UUID, Token> byCharacter = new LinkedHashMap<>();
        gone.forEach(token -> byCharacter.put(token.getCharacterId(), token));
        tokens.findByMapIdOrderByCreatedAt(map.getId()).forEach(token -> byCharacter.remove(token.getCharacterId()));
        return List.copyOf(byCharacter.values());
    }

    /**
     * Puts back the sheets, tokens, objects, floors, notes, walls and drawings, as they were and with their own ids,
     * taking away the pieces left of what was erased in part; the events are those of adding each thing again (and of
     * removing each piece).
     */
    private List<BoardEvent> putBack(UUID sessionId, UUID mapId, UndoStash.Deleted kept, Back back) {
        List<BoardEvent> events = new ArrayList<>();
        kept.sheets.forEach(sheets::restore);
        leaveOutWhatIsGone(sessionId, back.tokens());
        for (Token token : back.tokens()) {
            // its sheet, if it comes back too, is not committed yet: its description is taken from it
            kept.sheets.stream().filter(s -> s.getCharacterId().equals(token.getCharacterId())).findFirst()
                    .ifPresent(s -> token.setDescription(s.getDescription()));
            tokens.insert(token);
            events.add(BoardEvent.tokenAdded(mapId, tokenCache.dto(token)));
        }
        for (MapObject object : back.objects()) {
            StairsTags.Fitting fitting = tags.fitting(mapId, object.getId(), object.getStairs());
            object.setStairs(fitting.stairs());
            objects.insert(object);
            events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(object), fitting.takenTags()));
            events.addAll(tags.othersChanged(mapId, object.getId(), Stairs.NONE, object.getStairs()));
        }
        for (MapFloor floor : back.floors()) {
            floors.insert(floor);
            events.add(BoardEvent.floorAdded(mapId, FloorDto.from(floor)));
        }
        for (Note note : back.notes()) {
            notes.insert(note);
            events.add(BoardEvent.noteAdded(mapId, NoteDto.from(note)));
        }
        events.addAll(fog.wallsRemoved(mapId, back.wallPiecesLeft()));
        walls.deleteAll(back.wallPiecesLeft());
        for (Wall wall : back.walls()) {
            walls.insert(wall);
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(wall)));
        }
        for (Stroke piece : back.strokePiecesLeft()) {
            strokes.delete(piece);
            StrokeDto drawing = StrokeDto.from(piece);
            events.add(BoardEvent.strokeErased(mapId, piece.getId(),
                    fog.context(mapId).strokeVisible(drawing.playerDrawn(), drawing.points())));
        }
        for (Stroke stroke : back.strokes()) {
            strokes.insert(stroke);
            events.add(BoardEvent.strokeAdded(mapId, StrokeDto.from(stroke)));
        }
        return events;
    }

    /**
     * Puts the map's picture back as it was before the GM replaced or removed it, with its scale and offset; where the
     * change gave the board the new picture's size, the board's corner and size come back too, and with them what the
     * PCs had explored then (see {@link FogService#putBack}), while the map still shows what the change left, with the
     * same walls, objects, drawings and floors, and its fog was not started over since (see {@link
     * UndoStash#forgetFog}); otherwise the fog starts over. A picture the
     * campaign deleted meanwhile does not come back (see {@link UndoStash#forgetImage}).
     */
    private BoardEvent putBackPicture(GameMap map, UndoStash.Picture picture) {
        UndoStash.Board board = picture.board();
        FogContext before = board == null ? null : fog.lockedContext(map.getId());
        // What was explored belongs to the map as the change left it: after anything else, the fog starts over.
        boolean fogFits = board != null && board.left() != null
                && board.left().isOn(map, fog.shownOnExploredLand(map));
        // Kept up to date as the campaign deletes and merges pictures; one it no longer has is none.
        UUID imageId = picture.imageId();
        boolean stillThere = state.aside(() -> access.hasImage(map.getSessionId(), imageId)); // the fog may wait
        map.setMapImageId(stillThere ? imageId : null);
        map.setImageScale(picture.scale());
        map.setImageOffsetX(picture.offsetX());
        map.setImageOffsetY(picture.offsetY());
        if (board != null) {
            map.setOriginX(board.originX());
            map.setOriginY(board.originY());
            map.setWorldWidth(board.width());
            map.setWorldHeight(board.height());
            fog.putBack(map, before, fogFits ? board.fog() : null);
        }
        return BoardEvent.mapUpdated(MapDto.from(map));
    }

    /**
     * Forgets what is put back once the transaction has saved it, while the campaign's turn is still held, so a second
     * undo of the same id finds it gone. When the transaction fails instead, it stays kept, for a later undo.
     */
    private void forgetOnceSaved(UUID undoId, UndoStash.Deleted kept) {
        state.afterCommit(() -> undo.forget(undoId, kept));
    }

    /**
     * Takes out of the tokens put back what was deleted while they were kept, as deleting it did on the tokens on the
     * board (see {@link CampaignStates#update} and {@link CampaignMembers#removeParticipant}): states the campaign no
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
                tokens.findByCharacterId(sessionId, token.getCharacterId()).stream()
                        .filter(other -> other.getSessionId().equals(sessionId) && other.getType() == TokenType.PC)
                        .findFirst()
                        .ifPresent(other -> token.setOwnerParticipantId(other.getOwnerParticipantId()));
            }
        }
    }

    /**
     * Refuses putting things back that adding them would be refused for: a player putting back tokens while players may
     * not add tokens or are frozen, or past their own limit; and any limit of the map.
     */
    private void requireRoomFor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, Back back) {
        if (!back.tokens().isEmpty() && !actor.isGm()) {
            access.requireNotFrozen(actor, sessionId);
            access.requirePlayersAddTokens(sessionId);
            room.requirePlayerTokenRoom(mapId, actor.participantId(),
                    back.tokens().stream().filter(t -> BoardAccess.controls(actor, t)).count());
        }
        room.askedBy(actor).requireTokenRoom(mapId, back.tokens().size());
        room.requireObjectRoom(mapId, back.objects().size());
        room.requireNoteRoom(mapId, back.notes().size());
        room.requireWallRoom(mapId, back.walls().stream().mapToLong(Wall::lineCount).sum()
                - back.wallPiecesLeft().stream().mapToLong(Wall::lineCount).sum());
        if (!back.strokes().isEmpty()) {
            room.askedBy(actor).requireStrokeRoom(mapId, back.strokes().size() - back.strokePiecesLeft().size(),
                    back.strokes().stream().filter(Stroke::isPlayerDrawn).count()
                            - back.strokePiecesLeft().stream().filter(Stroke::isPlayerDrawn).count());
        }
        room.requireFloorRoom(mapId, back.floors(), null);
    }
}
