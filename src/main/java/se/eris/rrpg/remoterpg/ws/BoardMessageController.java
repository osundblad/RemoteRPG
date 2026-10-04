package se.eris.rrpg.remoterpg.ws;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;
import se.eris.rrpg.remoterpg.dto.GmView;
import se.eris.rrpg.remoterpg.dto.FogSettings;
import se.eris.rrpg.remoterpg.dto.GridColorCommand;
import se.eris.rrpg.remoterpg.dto.GridCommand;
import se.eris.rrpg.remoterpg.dto.GridOpacityCommand;
import se.eris.rrpg.remoterpg.dto.ImageOffsetCommand;
import se.eris.rrpg.remoterpg.dto.ImageScaleCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RenameMapCommand;
import se.eris.rrpg.remoterpg.dto.ResizeMapCommand;
import se.eris.rrpg.remoterpg.dto.RevealMapCommand;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.BoardService;
import se.eris.rrpg.remoterpg.service.FogService;
import se.eris.rrpg.remoterpg.service.MapService;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.security.Principal;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

/** STOMP commands from clients. Each command is validated by {@link BoardService} and then broadcast. */
@Controller
public class BoardMessageController {

    private static final Logger log = LoggerFactory.getLogger(BoardMessageController.class);

    /** The game master is not pestered more than this often by players asking to follow their view. */
    private static final long GM_VIEW_REQUEST_INTERVAL_MS = 1000;

    private final BoardService board;
    private final MapService maps;
    private final FogService fog;
    private final SessionService sessions;
    private final PresenceService presence;
    private final BoardEventPublisher publisher;

    /** When the game master was last asked for their view, per session, so the ask stays at most once a second. */
    private final ConcurrentMap<UUID, Long> lastGmViewRequest = new ConcurrentHashMap<>();

    public BoardMessageController(BoardService board, MapService maps, FogService fog, SessionService sessions,
                                  PresenceService presence, BoardEventPublisher publisher) {
        this.board = board;
        this.maps = maps;
        this.fog = fog;
        this.sessions = sessions;
        this.presence = presence;
        this.publisher = publisher;
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/add")
    public void addToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddTokenCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.addToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/move")
    public void moveToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload MoveTokenCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.moveToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/settings")
    public void updateSettings(@DestinationVariable UUID sessionId, @Payload SessionSettings cmd,
                               Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.updateSettings(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/assign")
    public void assignOwner(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AssignOwnerCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.assignOwner(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/update")
    public void updateToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload UpdateTokenCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.updateToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/remove")
    public void removeToken(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload RemoveTokenCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.removeToken(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/token/vision")
    public void setVision(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload SetVisionCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.setVision(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/fog/recalculate")
    public void recalculateFog(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, Principal principal) {
        board.recalculateFog(Principals.from(principal), sessionId, mapId);
    }

    // ---- notes (GM only) ----

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/add")
    public void addNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddNoteCommand cmd, Principal principal) {
        publisher.publish(sessionId, board.addNote(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/move")
    public void moveNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload MoveNoteCommand cmd, Principal principal) {
        publisher.publish(sessionId, board.moveNote(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/update")
    public void updateNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload UpdateNoteCommand cmd, Principal principal) {
        publisher.publish(sessionId, board.updateNote(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/note/remove")
    public void removeNote(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload RemoveNoteCommand cmd, Principal principal) {
        publisher.publish(sessionId, board.removeNote(Principals.from(principal), sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/add")
    public void addWall(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddWallCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.addWall(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/toggle")
    public void toggleDoor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload WallIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.toggleDoor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/reveal")
    public void revealSecretDoor(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload WallIdCommand cmd,
                                 Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.revealSecretDoor(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/wall/remove")
    public void removeWall(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload WallIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.removeWall(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/add")
    public void addStroke(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload AddStrokeCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.addStroke(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/erase")
    public void eraseStroke(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, @Payload EraseStrokeCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.eraseStroke(actor, sessionId, mapId, cmd));
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear")
    public void clearStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        BoardEvent event = board.clearStrokes(actor, sessionId, mapId);
        publisher.publish(sessionId, event);
    }

    @MessageMapping("/session/{sessionId}/map/{mapId}/stroke/clear-players")
    public void clearPlayerStrokes(@DestinationVariable UUID sessionId, @DestinationVariable UUID mapId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.clearPlayerStrokes(actor, sessionId, mapId));
    }

    // ---- maps ----

    @MessageMapping("/session/{sessionId}/maps/add")
    public void addMap(@DestinationVariable UUID sessionId, @Payload AddMapCommand cmd, Principal principal) {
        publisher.publish(sessionId, maps.addMap(Principals.from(principal), sessionId, cmd));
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

    /** GM only: removes a player and unassigns their tokens to the GM. */
    @MessageMapping("/session/{sessionId}/participant/{participantId}/remove")
    public void removeParticipant(@DestinationVariable UUID sessionId, @DestinationVariable UUID participantId,
                                  Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        sessions.removeParticipant(actor, sessionId, participantId)
                .forEach(event -> publisher.publish(sessionId, event));
    }

    // ---- show GM view ----

    /** A player asks where the game master is looking. Forwarded to the GM, at most once a second per session. */
    @MessageMapping("/session/{sessionId}/gm-view/request")
    public void requestGmView(@DestinationVariable UUID sessionId, Principal principal) {
        Principals.from(principal); // rejects anyone not in the session
        long now = System.currentTimeMillis();
        Long previous = lastGmViewRequest.get(sessionId);
        if (previous != null && now - previous < GM_VIEW_REQUEST_INTERVAL_MS) {
            return;
        }
        lastGmViewRequest.put(sessionId, now);
        publisher.toGm(sessionId, BoardEvent.gmViewRequest());
    }

    /** The game master shares their view; forwarded to the players only when that map is revealed to them. */
    @MessageMapping("/session/{sessionId}/gm-view/publish")
    public void publishGmView(@DestinationVariable UUID sessionId, @Payload GmView cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        if (!actor.isGm() || !actor.sessionId().equals(sessionId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the game master can share their view");
        }
        if (fog.isRevealed(cmd.mapId())) {
            publisher.toPlayers(sessionId, BoardEvent.gmView(cmd));
        }
    }

    @MessageExceptionHandler(ResponseStatusException.class)
    @SendToUser("/queue/errors")
    public ErrorMessage onRejected(ResponseStatusException e) {
        return new ErrorMessage(e.getStatusCode().value(), e.getReason());
    }

    @MessageExceptionHandler(Exception.class)
    @SendToUser("/queue/errors")
    public ErrorMessage onError(Exception e) {
        log.warn("Failed to handle board command", e);
        return new ErrorMessage(400, "Invalid command");
    }
}
