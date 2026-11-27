package se.eris.rrpg.remoterpg.ws;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.Header;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.messaging.converter.MessageConversionException;
import org.springframework.messaging.handler.annotation.support.MethodArgumentNotValidException;
import org.springframework.messaging.handler.annotation.support.MethodArgumentTypeMismatchException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Controller;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.FloorCommand;
import se.eris.rrpg.remoterpg.dto.RemoveFloorCommand;
import se.eris.rrpg.remoterpg.dto.ReorderFloorsCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.UndoIdCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseAlongCommand;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.ReorderObjectsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.RollCommand;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.DragSnapshots;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;
import se.eris.rrpg.remoterpg.dto.GmView;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.BackgroundColorCommand;
import se.eris.rrpg.remoterpg.dto.DefaultVisionCommand;
import se.eris.rrpg.remoterpg.dto.PlacementAreasCommand;
import se.eris.rrpg.remoterpg.dto.GridColorCommand;
import se.eris.rrpg.remoterpg.dto.GridCommand;
import se.eris.rrpg.remoterpg.dto.GridOpacityCommand;
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPartsCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPieceCommand;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.ReorderMapsCommand;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetRoleCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.LightSettings;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.FloorCommands;
import se.eris.rrpg.remoterpg.service.NoteCommands;
import se.eris.rrpg.remoterpg.service.ObjectCommands;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.service.TurnTracker;
import se.eris.rrpg.remoterpg.service.UndoService;
import se.eris.rrpg.remoterpg.service.WallCommands;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.StoredPositions.Kind;

import java.security.Principal;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/** STOMP commands from clients. Each command is validated by the board's services and then broadcast. */
@Controller
public class BoardMessageController {

    private static final Logger log = LoggerFactory.getLogger(BoardMessageController.class);

    /** The game master is not pestered more than this often by players asking to follow their view. */
    private static final long GM_VIEW_REQUEST_INTERVAL_MS = 1000;

    /** A participant pings at most this often. */
    static final long PING_INTERVAL_MS = 400;
    /** A participant rolls at most this often, so a stuck key cannot flood the dice log. */
    static final long ROLL_INTERVAL_MS = 250;

    private final TokenCommands tokenCommands;
    private final BoardSettings boardSettings;
    private final TurnTracker turnTracker;
    private final NoteCommands noteCommands;
    private final ObjectCommands objectCommands;
    private final FloorCommands floorCommands;
    private final WallCommands wallCommands;
    private final DrawingCommands drawingCommands;
    private final UndoService undoService;
    private final MapService maps;
    private final FogService fog;
    private final SessionService sessions;
    private final PresenceService presence;
    private final BoardEventPublisher publisher;
    private final DiceRolls dice;
    private final ParticipantSockets sockets;
    private final DragRelays drags;
    /** Relays the positions of a drag under way without the database (see {@link DragSnapshots}). */
    private final DragSnapshots dragSnapshots;
    /** The drags whose positions went out and whose final move has not come yet (see {@link AbandonedDrags}). */
    private final UnfinishedDrags unfinished;

    /** When the game master was last asked for their view, per session, so the ask stays at most once a second. */
    private final MinInterval<UUID> gmViewRequests = new MinInterval<>(GM_VIEW_REQUEST_INTERVAL_MS,
            System::currentTimeMillis);

    /** Who is waiting to follow the GM's view, per session. The GM's next answer goes to exactly these players. */
    private final ConcurrentMap<UUID, Set<UUID>> pendingGmViewRequests = new ConcurrentHashMap<>();

    /** When each participant last pinged. */
    private final MinInterval<UUID> pings = new MinInterval<>(PING_INTERVAL_MS, System::currentTimeMillis);
    /** When each participant last rolled. */
    private final MinInterval<UUID> rolls = new MinInterval<>(ROLL_INTERVAL_MS, System::currentTimeMillis);

    /**
     * Forgets the times of pings, rolls and requests for the GM's view older than a minute, and who waited for a view the
     * GM never shared, so the maps do not keep an entry for every participant and campaign there has ever been. Only
     * the last few hundred milliseconds matter.
     */
    @Scheduled(fixedRate = 60_000)
    public void forgetOldTimes() {
        pings.forgetOlderThan(60_000);
        rolls.forgetOlderThan(60_000);
        gmViewRequests.forgetOlderThan(60_000);
        // Nobody has asked for the GM's view in a minute (every ask records or falls within a recorded time): a GM
        // who never answered leaves no waiting list behind.
        pendingGmViewRequests.keySet().removeIf(sessionId -> !gmViewRequests.seenWithin(sessionId, 60_000));
    }

    public BoardMessageController(TokenCommands tokenCommands, BoardSettings boardSettings, TurnTracker turnTracker, NoteCommands noteCommands, ObjectCommands objectCommands, FloorCommands floorCommands, WallCommands wallCommands, DrawingCommands drawingCommands, UndoService undoService,
                                  MapService maps, FogService fog, SessionService sessions,
                                  PresenceService presence, BoardEventPublisher publisher, DiceRolls dice,
                                  ParticipantSockets sockets, DragRelays drags, DragSnapshots dragSnapshots,
                                  UnfinishedDrags unfinished) {
        this.dragSnapshots = dragSnapshots;
        this.unfinished = unfinished;
        this.dice = dice;
        this.sockets = sockets;
        this.drags = drags;
        this.tokenCommands = tokenCommands;
        this.boardSettings = boardSettings;
        this.turnTracker = turnTracker;
        this.noteCommands = noteCommands;
        this.objectCommands = objectCommands;
        this.floorCommands = floorCommands;
        this.wallCommands = wallCommands;
        this.drawingCommands = drawingCommands;
        this.undoService = undoService;
        this.maps = maps;
        this.fog = fog;
        this.sessions = sessions;
        this.presence = presence;
        this.publisher = publisher;
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/add")
    public void addToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddTokenCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, tokenCommands.addToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/copy")
    public void copyTokens(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload CopyTokensCommand cmd, Principal principal) {
        tokenCommands.copyTokens(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/move")
    public void moveToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload MoveTokenCommand cmd,
                          @Header(SimpMessageHeaderAccessor.SESSION_ID_HEADER) String socketId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (!drags.allow(actor.participantId(), cmd.tokenId(), cmd.done())) {
            return;
        }
        BoardEvent relayed = dragSnapshots.relayToken(actor, sessionId, mapId, cmd);
        publisher.publish(sessionId, relayed != null ? relayed : tokenCommands.moveToken(actor, sessionId, mapId, cmd));
        unfinished.moved(actor.participantId(), cmd.tokenId(), Kind.TOKEN, sessionId, mapId, socketId, cmd.done());
    }

    @MessageMapping("/session/{sessionId}/settings")
    public void updateSettings(@DestinationVariable UUID sessionId, @Payload SettingsChange cmd,
                               Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, boardSettings.updateSettings(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/assign")
    public void assignOwner(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AssignOwnerCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        tokenCommands.assignOwner(actor, sessionId, mapId, cmd).forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/update")
    public void updateToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload UpdateTokenCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, tokenCommands.updateToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/remove")
    public void removeToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload RemoveTokenCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, tokenCommands.removeToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/reveal")
    public void revealToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                            @Payload RevealTokenCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, tokenCommands.setTokenRevealed(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/vision")
    public void setVision(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload SetVisionCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, tokenCommands.setVision(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/light")
    public void setTokenLight(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload SetTokenLightCommand cmd, Principal principal) {
        publisher.publish(sessionId, tokenCommands.setLight(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/light")
    public void setLight(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload LightSettings cmd, Principal principal) {
        publisher.publish(sessionId, maps.setLight(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fog/recalculate")
    public void recalculateFog(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, Principal principal) {
        wallCommands.recalculateFog(Principals.from(principal), sessionId, mapId);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fog/reset")
    public void resetExploration(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, Principal principal) {
        wallCommands.resetExploration(Principals.from(principal), sessionId, mapId);
    }

    // ---- notes (GM only) ----

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/add")
    public void addNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddNoteCommand cmd, Principal principal) {
        publisher.publish(sessionId, noteCommands.addNote(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/move")
    public void moveNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload MoveNoteCommand cmd,
                         @Header(SimpMessageHeaderAccessor.SESSION_ID_HEADER) String socketId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (!drags.allow(actor.participantId(), cmd.noteId(), cmd.done())) {
            return;
        }
        BoardEvent relayed = dragSnapshots.relayNote(actor, sessionId, mapId, cmd);
        publisher.publish(sessionId, relayed != null ? relayed : noteCommands.moveNote(actor, sessionId, mapId, cmd));
        unfinished.moved(actor.participantId(), cmd.noteId(), Kind.NOTE, sessionId, mapId, socketId, cmd.done());
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/update")
    public void updateNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload UpdateNoteCommand cmd, Principal principal) {
        publisher.publish(sessionId, noteCommands.updateNote(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/remove")
    public void removeNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload RemoveNoteCommand cmd, Principal principal) {
        publisher.publish(sessionId, noteCommands.removeNote(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/add")
    public void addObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddObjectCommand cmd, Principal principal) {
        publisher.publish(sessionId, objectCommands.addObject(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/move")
    public void moveObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload MoveObjectCommand cmd,
                           @Header(SimpMessageHeaderAccessor.SESSION_ID_HEADER) String socketId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (!drags.allow(actor.participantId(), cmd.objectId(), cmd.done())) {
            return;
        }
        BoardEvent relayed = dragSnapshots.relayObject(actor, sessionId, mapId, cmd);
        if (relayed != null) {
            publisher.publish(sessionId, relayed);
        } else {
            objectCommands.moveObject(actor, sessionId, mapId, cmd)
                    .forEach(publisher.to(sessionId));
        }
        unfinished.moved(actor.participantId(), cmd.objectId(), Kind.OBJECT, sessionId, mapId, socketId, cmd.done());
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/update")
    public void updateObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload UpdateObjectCommand cmd, Principal principal) {
        objectCommands.updateObject(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/duplicate")
    public void duplicateObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload DuplicateObjectCommand cmd, Principal principal) {
        objectCommands.duplicateObject(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/reorder")
    public void reorderObjects(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload ReorderObjectsCommand cmd, Principal principal) {
        objectCommands.reorderObjects(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/object/remove")
    public void removeObject(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload RemoveObjectCommand cmd, Principal principal) {
        objectCommands.removeObject(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/add")
    public void addFloor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload FloorCommand cmd, Principal principal) {
        publisher.publish(sessionId, floorCommands.addFloor(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/update")
    public void updateFloor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload FloorCommand cmd, Principal principal) {
        publisher.publish(sessionId, floorCommands.updateFloor(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/reorder")
    public void reorderFloors(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload ReorderFloorsCommand cmd, Principal principal) {
        floorCommands.reorderFloors(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/floor/remove")
    public void removeFloor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload RemoveFloorCommand cmd, Principal principal) {
        publisher.publish(sessionId, floorCommands.removeFloor(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/add")
    public void addWall(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddWallCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, wallCommands.addWall(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/add-many")
    public void addWalls(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddWallsCommand cmd,
                         Principal principal) {
        wallCommands.addWalls(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/toggle")
    public void toggleDoor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload WallIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, wallCommands.toggleDoor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/reveal")
    public void revealSecretDoor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload WallIdCommand cmd,
                                 Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, wallCommands.revealSecretDoor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/erase-piece")
    public void eraseWallPiece(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload EraseWallPieceCommand cmd, Principal principal) {
        wallCommands.eraseWallPiece(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/erase-parts")
    public void eraseWallParts(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload EraseWallPartsCommand cmd, Principal principal) {
        wallCommands.eraseWallParts(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/remove")
    public void removeWall(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload WallIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, wallCommands.removeWall(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/add")
    public void addStroke(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddStrokeCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, drawingCommands.addStroke(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/erase")
    public void eraseStroke(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload EraseStrokeCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, drawingCommands.eraseStroke(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/erase-along")
    public void eraseAlong(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                           @Payload EraseAlongCommand cmd, Principal principal) {
        drawingCommands.eraseAlong(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear")
    public void clearStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload(required = false) UndoIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        BoardEvent event = drawingCommands.clearStrokes(actor, sessionId, mapId, undoIdOf(cmd));
        publisher.publish(sessionId, event);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear-players")
    public void clearPlayerStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   @Payload(required = false) UndoIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, drawingCommands.clearPlayerStrokes(actor, sessionId, mapId, undoIdOf(cmd)));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear-mine")
    public void clearMyStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload(required = false) UndoIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        drawingCommands.clearMyStrokes(actor, sessionId, mapId, undoIdOf(cmd))
                .forEach(publisher.to(sessionId));
    }

    /** Puts back what the sender deleted with an undo id; see {@link UndoService#restore}. */
    @MessageMapping("/session/{sessionId}/undo/restore")
    public void restore(@DestinationVariable UUID sessionId, @Payload RestoreCommand cmd, Principal principal) {
        undoService.restore(Principals.from(principal), sessionId, cmd).forEach(publisher.to(sessionId));
    }

    private static UUID undoIdOf(UndoIdCommand cmd) {
        return cmd == null ? null : cmd.undoId();
    }

    // ---- maps ----

    @MessageMapping("/session/{sessionId}/maps/add")
    public void addMap(@DestinationVariable UUID sessionId, @Payload AddMapCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.addMap(Principals.from(principal), sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/maps/reorder")
    public void reorderMaps(@DestinationVariable UUID sessionId, @Payload ReorderMapsCommand cmd, Principal principal) {
        maps.reorderMaps(Principals.from(principal), sessionId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/rename")
    public void renameMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload RenameMapCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.renameMap(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/reveal")
    public void revealMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload RevealMapCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setRevealed(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/grid")
    public void setGrid(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload GridCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setGridVisible(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/grid-color")
    public void setGridColor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                             @Payload GridColorCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setGridColor(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/background-color")
    public void setBackgroundColor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                   @Payload BackgroundColorCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setBackgroundColor(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/default-vision")
    public void setDefaultVision(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload DefaultVisionCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setDefaultVision(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/placement-areas")
    public void setPlacementAreas(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  @Payload PlacementAreasCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setPlacementAreas(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/turns")
    public void setTurnsEnabled(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                @Payload TurnsCommand cmd, Principal principal) {
        turnTracker.setTurnsEnabled(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/turn/next")
    public void nextTurn(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, Principal principal) {
        turnTracker.nextTurn(Principals.from(principal), sessionId, mapId)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/turn/set")
    public void setTurn(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                        @Payload SetTurnCommand cmd, Principal principal) {
        publisher.publish(sessionId, turnTracker.setTurn(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/acted")
    public void setActed(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                         @Payload SetActedCommand cmd, Principal principal) {
        publisher.publish(sessionId, turnTracker.setActed(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/states")
    public void setStatesEnabled(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                 @Payload StatesCommand cmd, Principal principal) {
        turnTracker.setStatesEnabled(Principals.from(principal), sessionId, mapId, cmd)
                .forEach(publisher.to(sessionId));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/state")
    public void setTokenState(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload SetTokenStateCommand cmd, Principal principal) {
        publisher.publish(sessionId, turnTracker.setTokenState(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/image-scale")
    public void setImageScale(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                              @Payload ImageScaleCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setImageScale(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/image-offset")
    public void setImageOffset(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload ImageOffsetCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setImageOffset(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/grid-opacity")
    public void setGridOpacity(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                               @Payload GridOpacityCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.setGridOpacity(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/size")
    public void resizeMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          @Payload ResizeMapCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.resizeMap(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fog-settings")
    public void updateFogSettings(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                                  @Payload FogSettings cmd, Principal principal) {
        publisher.publish(sessionId, maps.updateFogSettings(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/remove")
    public void removeMap(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId,
                          Principal principal) {
        publisher.publish(sessionId, maps.removeMap(Principals.from(principal), sessionId, mapId));
    }

    // ---- presence ----

    /** A client's heartbeat. Keeps the sender counted as present; the first ping announces them as connected. */
    @MessageMapping("/session/{sessionId}/ping")
    public void ping(@DestinationVariable UUID sessionId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (actor.sessionId().equals(sessionId)) {
            presence.ping(sessionId, actor.participantId());
        }
    }

    /**
     * GM only: removes a player and unassigns their tokens to the GM. The player's open connections are closed once the
     * removal is announced, so they stop getting the game's events; their login no longer works for a new one.
     */
    @MessageMapping("/session/{sessionId}/participant/{participantId}/remove")
    public void removeParticipant(@DestinationVariable UUID sessionId, @DestinationVariable UUID participantId,
                                  Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        List<BoardEvent> events = sessions.removeParticipant(actor, sessionId, participantId);
        try {
            events.forEach(publisher.to(sessionId));
        } finally {
            // Closed even if announcing it failed: the removal is saved, and an open connection would go on.
            sockets.close(participantId);
        }
    }

    /**
     * Owner: makes a participant a GM or a player. Their open connections are closed once it is announced, so they
     * come back in their new role (a GM's connection carries what a player may not see).
     */
    @MessageMapping("/session/{sessionId}/participant/{participantId}/role")
    public void setRole(@DestinationVariable UUID sessionId, @DestinationVariable UUID participantId,
                        @Payload SetRoleCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        BoardEvent changed = sessions.setRole(actor, sessionId, participantId, cmd.role());
        try {
            publisher.publish(sessionId, changed);
        } finally {
            // Closed even if announcing it failed: the role is saved, and the old connection carries the old role.
            sockets.close(participantId, ParticipantSockets.ROLE_CHANGED);
        }
    }

    /** Owner: gives the campaign to another GM who is signed in. */
    @MessageMapping("/session/{sessionId}/participant/{participantId}/owner")
    public void transferOwnership(@DestinationVariable UUID sessionId, @DestinationVariable UUID participantId,
                                  Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        sessions.transferOwnership(actor, sessionId, participantId)
                .forEach(publisher.to(sessionId));
    }

    // ---- pings ----

    /**
     * Anyone points at a spot on a map. Not stored; players only get pings on maps shown to them (see PlayerFilter).
     * A participant's pings closer together than {@link #PING_INTERVAL_MS} are dropped, so holding Alt and clicking
     * cannot flood the table.
     */
    @MessageMapping("/session/{sessionId}/map/{mapId}/ping")
    public void ping(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload PingCommand cmd,
                     Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        BoardEvent event = drawingCommands.ping(actor, sessionId, mapId, cmd);
        if (pings.allow(actor.participantId())) {
            publisher.publish(sessionId, event);
        }
    }

    // ---- dice ----

    /**
     * Anyone rolls dice; everybody sees the result, or for a hidden roll only the game master and the roller. Rolls
     * closer together than {@link #ROLL_INTERVAL_MS} are refused.
     */
    @MessageMapping("/session/{sessionId}/roll")
    public void roll(@DestinationVariable UUID sessionId, @Payload RollCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (!rolls.allow(actor.participantId())) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Rolling too fast, wait a moment");
        }
        publisher.publishRoll(sessionId, BoardEvent.rolled(dice.roll(actor, sessionId, cmd)));
    }

    // ---- show GM view ----

    /**
     * A player asks where the game master is looking. The asker is remembered so the GM's answer reaches only them;
     * the GM is nudged at most once a second per session, so a flurry of asks is a single prompt.
     */
    @MessageMapping("/session/{sessionId}/gm-view/request")
    public void requestGmView(@DestinationVariable UUID sessionId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (!actor.sessionId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not a participant of this session");
        }
        // Remember the asker even when the GM is not nudged again, so they still get the next shared view.
        pendingGmViewRequests.computeIfAbsent(sessionId, _ -> ConcurrentHashMap.newKeySet()).add(actor.participantId());
        if (gmViewRequests.allow(sessionId)) {
            publisher.toGm(sessionId, BoardEvent.gmViewRequest());
        }
    }

    /**
     * The game master shares their view. It is delivered privately to each player who is asked to follow (and only when
     * that map is revealed), so other players stay where they are.
     */
    @MessageMapping("/session/{sessionId}/gm-view/publish")
    public void publishGmView(@DestinationVariable UUID sessionId, @Payload GmView cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (!actor.isGm() || !actor.sessionId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the game master can share their view");
        }
        if (cmd.mapId() == null || !fog.isRevealedIn(sessionId, cmd.mapId())) {
            // the GM is on a hidden map (or names one not of the campaign); leave the asker pending until the GM is on
            // one they may see
            return;
        }
        Set<UUID> waiting = pendingGmViewRequests.remove(sessionId);
        if (waiting == null) {
            return;
        }
        BoardEvent event = BoardEvent.gmView(cmd);
        waiting.forEach(requester -> publisher.gmViewTo(requester, event));
    }

    // Errors go only to the tab (WebSocket session) that sent the command, not to every tab of the participant.

    @MessageExceptionHandler(ResponseStatusException.class)
    @SendToUser(destinations = "/queue/errors", broadcast = false)
    public ErrorMessage onRejected(ResponseStatusException e) {
        return new ErrorMessage(e.getStatusCode().value(), e.getReason());
    }

    /** A command that cannot be read or is not valid: the client's mistake, logged only when debugging. */
    @MessageExceptionHandler({MessageConversionException.class, MethodArgumentNotValidException.class,
            MethodArgumentTypeMismatchException.class})
    @SendToUser(destinations = "/queue/errors", broadcast = false)
    public ErrorMessage onMalformed(Exception e) {
        log.debug("Malformed board command: {}", e.getMessage());
        return new ErrorMessage(400, "Invalid command");
    }

    /**
     * Anything else is the server's fault, not the command's (the database, say): a 500, as over HTTP, so the client
     * does not take it for a command it should not have sent. It loads the board again either way.
     */
    @MessageExceptionHandler(Exception.class)
    @SendToUser(destinations = "/queue/errors", broadcast = false)
    public ErrorMessage onError(Exception e) {
        log.warn("Failed to handle board command", e);
        return new ErrorMessage(500, SERVER_FAULT);
    }

    /** What the client is told of a fault of the server's. */
    static final String SERVER_FAULT = "The server could not do that; the board is loaded again";
}
