package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Validates and applies board commands. The server is authoritative: who may do what is decided here,
 * never by the client.
 */
@Service
@Transactional
public class BoardService {

    static final double MAX_COORDINATE = 100_000;
    static final int MAX_STROKE_VALUES = 4_000;
    static final int MAX_STROKES_PER_SESSION = 5_000;
    static final int MAX_TOKENS_PER_SESSION = 500;
    public static final int MAX_TOKENS_PER_PLAYER = 10;
    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$");

    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final ParticipantRepository participants;
    private final StoredImageRepository images;
    private final GameSessionRepository sessions;

    public BoardService(TokenRepository tokens, StrokeRepository strokes, ParticipantRepository participants,
                        StoredImageRepository images, GameSessionRepository sessions) {
        this.sessions = sessions;
        this.tokens = tokens;
        this.strokes = strokes;
        this.participants = participants;
        this.images = images;
    }

    // ---- tokens ----

    /**
     * The GM can add any token. When the GM allows it, a player can add PC tokens for themselves: the type, owner
     * and picture are then decided by the server, not by the command.
     */
    public BoardEvent addToken(ParticipantPrincipal actor, UUID sessionId, AddTokenCommand cmd) {
        Access.requireMember(actor, sessionId);
        TokenType type;
        UUID owner;
        UUID imageId;
        if (actor.isGm()) {
            if (cmd.type() == null) {
                throw Errors.badRequest("Token type is required");
            }
            type = cmd.type();
            owner = type == TokenType.PC ? requireOwner(sessionId, cmd.ownerParticipantId()) : null;
            imageId = cmd.imageId();
            if (imageId != null && !images.existsByIdAndSessionId(imageId, sessionId)) {
                throw Errors.badRequest("Unknown image");
            }
        } else {
            boolean allowed = sessions.findById(sessionId).map(GameSession::isPlayersAddTokens).orElse(false);
            if (!allowed) {
                throw Errors.forbidden("The game master has not allowed players to add tokens");
            }
            if (tokens.countBySessionIdAndOwnerParticipantId(sessionId, actor.participantId())
                    >= MAX_TOKENS_PER_PLAYER) {
                throw Errors.badRequest("You can have at most " + MAX_TOKENS_PER_PLAYER + " tokens");
            }
            type = TokenType.PC;
            owner = actor.participantId();
            imageId = null;
        }
        String label = cmd.label() == null ? "" : cmd.label().trim();
        if (label.isEmpty() || label.length() > 50) {
            throw Errors.badRequest("Token label must be 1-50 characters");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        requireColor(cmd.color());
        if (tokens.countBySessionId(sessionId) >= MAX_TOKENS_PER_SESSION) {
            throw Errors.badRequest("Too many tokens");
        }
        Token token = tokens.save(new Token(sessionId, type, label, cmd.x(), cmd.y(), cmd.color(), owner, imageId));
        return BoardEvent.tokenAdded(TokenDto.from(token));
    }

    public BoardEvent moveToken(ParticipantPrincipal actor, UUID sessionId, MoveTokenCommand cmd) {
        Access.requireMember(actor, sessionId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        Token token = tokens.findByIdAndSessionId(cmd.tokenId(), sessionId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm() && !mayMove(actor, sessionId, token)) {
            throw Errors.forbidden("You can only move your own PC token");
        }
        if (cmd.done()) {
            token.setX(cmd.x());
            token.setY(cmd.y());
            tokens.save(token);
        }
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        TokenDto moved = new TokenDto(token.getId(), token.getType(), token.getLabel(), cmd.x(), cmd.y(),
                token.getColor(), token.getOwnerParticipantId(), token.getImageId());
        return BoardEvent.tokenMoved(moved, cmd.done());
    }

    public BoardEvent updateSettings(ParticipantPrincipal actor, UUID sessionId, SessionSettings cmd) {
        Access.requireGm(actor, sessionId);
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        session.setPlayersMoveAnyPc(cmd.playersMoveAnyPc());
        session.setPlayersAddTokens(cmd.playersAddTokens());
        return BoardEvent.settingsChanged(new SessionSettings(session.isPlayersMoveAnyPc(), session.isPlayersAddTokens()));
    }

    public BoardEvent assignOwner(ParticipantPrincipal actor, UUID sessionId, AssignOwnerCommand cmd) {
        Access.requireGm(actor, sessionId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndSessionId(cmd.tokenId(), sessionId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (token.getType() != TokenType.PC) {
            throw Errors.badRequest("Only PC tokens can be controlled by a player");
        }
        token.setOwnerParticipantId(requireOwner(sessionId, cmd.ownerParticipantId()));
        return BoardEvent.tokenUpdated(TokenDto.from(tokens.save(token)));
    }

    public BoardEvent removeToken(ParticipantPrincipal actor, UUID sessionId, RemoveTokenCommand cmd) {
        Access.requireGm(actor, sessionId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndSessionId(cmd.tokenId(), sessionId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        tokens.delete(token);
        return BoardEvent.tokenRemoved(token.getId());
    }

    // ---- drawing ----

    public BoardEvent addStroke(ParticipantPrincipal actor, UUID sessionId, AddStrokeCommand cmd) {
        Access.requireGm(actor, sessionId);
        requireColor(cmd.color());
        if (!(cmd.width() >= 0.5 && cmd.width() <= 100)) {
            throw Errors.badRequest("Stroke width must be between 0.5 and 100");
        }
        List<Double> points = cmd.points();
        if (points == null || points.size() < 2 || points.size() % 2 != 0 || points.size() > MAX_STROKE_VALUES) {
            throw Errors.badRequest("Invalid stroke points");
        }
        points.forEach(BoardService::requireCoordinate);
        if (strokes.countBySessionId(sessionId) >= MAX_STROKES_PER_SESSION) {
            throw Errors.badRequest("Too many strokes; clear the drawing first");
        }
        String serialized = points.stream().map(d -> Double.toString(round(d))).collect(Collectors.joining(","));
        Stroke stroke = strokes.save(new Stroke(sessionId, cmd.color(), cmd.width(), serialized));
        return BoardEvent.strokeAdded(StrokeDto.from(stroke));
    }

    public BoardEvent eraseStroke(ParticipantPrincipal actor, UUID sessionId, EraseStrokeCommand cmd) {
        Access.requireGm(actor, sessionId);
        if (cmd.strokeId() == null) {
            throw Errors.badRequest("Stroke id is required");
        }
        if (strokes.deleteByIdAndSessionId(cmd.strokeId(), sessionId) == 0) {
            throw Errors.notFound("Stroke not found");
        }
        return BoardEvent.strokeErased(cmd.strokeId());
    }

    public BoardEvent clearStrokes(ParticipantPrincipal actor, UUID sessionId) {
        Access.requireGm(actor, sessionId);
        strokes.deleteBySessionId(sessionId);
        return BoardEvent.strokesCleared();
    }

    // ---- validation ----

    /** A player may move a PC token they own, or any PC token when the GM enabled that option. */
    private boolean mayMove(ParticipantPrincipal actor, UUID sessionId, Token token) {
        if (token.getType() != TokenType.PC) {
            return false;
        }
        if (actor.participantId().equals(token.getOwnerParticipantId())) {
            return true;
        }
        return sessions.findById(sessionId).map(GameSession::isPlayersMoveAnyPc).orElse(false);
    }

    /** Returns the owner id after checking it is a player of this session; null means "nobody". */
    private UUID requireOwner(UUID sessionId, UUID ownerId) {
        if (ownerId == null) {
            return null;
        }
        var participant = participants.findByIdAndSessionId(ownerId, sessionId)
                .orElseThrow(() -> Errors.badRequest("Unknown owner"));
        if (participant.getRole() != Role.PLAYER) {
            throw Errors.badRequest("Only players can own a PC token");
        }
        return ownerId;
    }

    private static void requireCoordinate(double value) {
        if (!Double.isFinite(value) || Math.abs(value) > MAX_COORDINATE) {
            throw Errors.badRequest("Coordinate out of range");
        }
    }

    private static void requireColor(String color) {
        if (color == null || !COLOR.matcher(color).matches()) {
            throw Errors.badRequest("Color must be a hex value like #aabbcc");
        }
    }

    private static double round(double value) {
        return Math.round(value * 100.0) / 100.0;
    }
}
