package se.eris.rrpg.remoterpg.ws;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.ErrorMessage;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.Principals;
import se.eris.rrpg.remoterpg.service.BoardService;

import java.security.Principal;
import java.util.UUID;

/** STOMP commands from clients. Each command is validated by {@link BoardService} and then broadcast. */
@Controller
public class BoardMessageController {

    private static final Logger log = LoggerFactory.getLogger(BoardMessageController.class);

    private final BoardService board;
    private final BoardEventPublisher publisher;

    public BoardMessageController(BoardService board, BoardEventPublisher publisher) {
        this.board = board;
        this.publisher = publisher;
    }

    @MessageMapping("/session/{sessionId}/token/add")
    public void addToken(@DestinationVariable UUID sessionId, @Payload AddTokenCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.addToken(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/token/move")
    public void moveToken(@DestinationVariable UUID sessionId, @Payload MoveTokenCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.moveToken(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/settings")
    public void updateSettings(@DestinationVariable UUID sessionId, @Payload SessionSettings cmd,
                               Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.updateSettings(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/token/assign")
    public void assignOwner(@DestinationVariable UUID sessionId, @Payload AssignOwnerCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.assignOwner(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/token/remove")
    public void removeToken(@DestinationVariable UUID sessionId, @Payload RemoveTokenCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.removeToken(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/token/vision")
    public void setVision(@DestinationVariable UUID sessionId, @Payload SetVisionCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.setVision(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/fog/recalculate")
    public void recalculateFog(@DestinationVariable UUID sessionId, Principal principal) {
        board.recalculateFog(Principals.from(principal), sessionId);
    }

    @MessageMapping("/session/{sessionId}/wall/add")
    public void addWall(@DestinationVariable UUID sessionId, @Payload AddWallCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.addWall(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/wall/toggle")
    public void toggleDoor(@DestinationVariable UUID sessionId, @Payload WallIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.toggleDoor(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/wall/reveal")
    public void revealSecretDoor(@DestinationVariable UUID sessionId, @Payload WallIdCommand cmd,
                                 Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.revealSecretDoor(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/wall/remove")
    public void removeWall(@DestinationVariable UUID sessionId, @Payload WallIdCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.removeWall(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/stroke/add")
    public void addStroke(@DestinationVariable UUID sessionId, @Payload AddStrokeCommand cmd, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.addStroke(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/stroke/erase")
    public void eraseStroke(@DestinationVariable UUID sessionId, @Payload EraseStrokeCommand cmd,
                            Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.eraseStroke(actor, sessionId, cmd));
    }

    @MessageMapping("/session/{sessionId}/stroke/clear")
    public void clearStrokes(@DestinationVariable UUID sessionId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        BoardEvent event = board.clearStrokes(actor, sessionId);
        publisher.publish(sessionId, event);
    }

    @MessageMapping("/session/{sessionId}/stroke/clear-players")
    public void clearPlayerStrokes(@DestinationVariable UUID sessionId, Principal principal) {
        ParticipantPrincipal actor = Principals.from(principal);
        publisher.publish(sessionId, board.clearPlayerStrokes(actor, sessionId));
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
