package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.Locale;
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
    static final int MAX_STROKES_PER_MAP = 5_000;
    static final int MAX_PLAYER_STROKES_PER_MAP = 1_000;
    static final int MAX_TOKENS_PER_MAP = 500;
    public static final int MAX_TOKENS_PER_PLAYER = 10;
    static final int MAX_WALLS_PER_MAP = 2_000;
    static final int MAX_VISION_RADIUS = 30;
    static final int MAX_NOTES_PER_MAP = 200;
    static final int MAX_NOTE_TITLE = 100;
    static final int MAX_NOTE_TEXT = 10_000;
    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$");

    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final ParticipantRepository participants;
    private final StoredImageRepository images;
    private final GameSessionRepository sessions;
    private final GameMapRepository maps;
    private final WallRepository walls;
    private final NoteRepository notes;
    private final FogService fog;

    public BoardService(TokenRepository tokens, StrokeRepository strokes, ParticipantRepository participants,
                        StoredImageRepository images, GameSessionRepository sessions, GameMapRepository maps,
                        WallRepository walls, NoteRepository notes, FogService fog) {
        this.sessions = sessions;
        this.maps = maps;
        this.walls = walls;
        this.notes = notes;
        this.fog = fog;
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
    public BoardEvent addToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddTokenCommand cmd) {
        GameMap map = mapFor(actor, sessionId, mapId);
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
            if (tokens.countByMapIdAndOwnerParticipantId(mapId, actor.participantId())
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
        if (tokens.countByMapId(mapId) >= MAX_TOKENS_PER_MAP) {
            throw Errors.badRequest("Too many tokens");
        }
        Token token = new Token(sessionId, mapId, type, label, cmd.x(), cmd.y(), cmd.color(), owner, imageId);
        token.setDescription(actor.isGm() ? description(cmd.description()) : "");
        token = tokens.save(token);
        if (type == TokenType.PC) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.tokenAdded(mapId, TokenDto.from(token));
    }

    public BoardEvent moveToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveTokenCommand cmd) {
        mapFor(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm() && !mayMove(actor, sessionId, token)) {
            throw Errors.forbidden("You can only move your own PC token");
        }
        if (cmd.done()) {
            token.setX(cmd.x());
            token.setY(cmd.y());
            tokens.save(token);
            if (token.getType() == TokenType.PC) {
                fog.autoRecalculate(mapId);
            }
        }
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        TokenDto moved = new TokenDto(token.getId(), token.getType(), token.getLabel(), token.getDescription(),
                cmd.x(), cmd.y(), token.getColor(), token.getOwnerParticipantId(), token.getImageId(),
                token.getVisionRadius());
        return BoardEvent.tokenMoved(mapId, moved, cmd.done());
    }

    static final int MIN_DOOR_THICKNESS = 4;
    static final int MAX_DOOR_THICKNESS = 40;

    public BoardEvent updateSettings(ParticipantPrincipal actor, UUID sessionId, SessionSettings cmd) {
        Access.requireGm(actor, sessionId);
        if (cmd.doorThickness() < MIN_DOOR_THICKNESS || cmd.doorThickness() > MAX_DOOR_THICKNESS) {
            throw Errors.badRequest("The door thickness must be between " + MIN_DOOR_THICKNESS + " and "
                    + MAX_DOOR_THICKNESS + " pixels");
        }
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        session.setPlayersMoveAnyPc(cmd.playersMoveAnyPc());
        session.setPlayersAddTokens(cmd.playersAddTokens());
        session.setPlayersDraw(cmd.playersDraw());
        session.setDoorThickness(cmd.doorThickness());
        return BoardEvent.settingsChanged(settingsOf(session));
    }

    public static SessionSettings settingsOf(GameSession session) {
        return new SessionSettings(session.isPlayersMoveAnyPc(), session.isPlayersAddTokens(), session.isPlayersDraw(),
                session.getDoorThickness());
    }

    public BoardEvent assignOwner(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AssignOwnerCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (token.getType() != TokenType.PC) {
            throw Errors.badRequest("Only PC tokens can be controlled by a player");
        }
        token.setOwnerParticipantId(requireOwner(sessionId, cmd.ownerParticipantId()));
        return BoardEvent.tokenUpdated(mapId, TokenDto.from(tokens.save(token)));
    }

    /**
     * Renames a token and sets its color and picture. The GM may edit any token and also its description; a player
     * may edit a token they own (name, color, picture), but never its GM-only description.
     */
    public BoardEvent updateToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UpdateTokenCommand cmd) {
        mapFor(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm() && !actor.participantId().equals(token.getOwnerParticipantId())) {
            throw Errors.forbidden("You can only edit your own token");
        }
        String label = cmd.label() == null ? "" : cmd.label().trim();
        if (label.isEmpty() || label.length() > 50) {
            throw Errors.badRequest("Token label must be 1-50 characters");
        }
        requireColor(cmd.color());
        if (cmd.imageId() != null && !images.existsByIdAndSessionId(cmd.imageId(), sessionId)) {
            throw Errors.badRequest("Unknown image");
        }
        token.setLabel(label);
        token.setColor(cmd.color());
        token.setImageId(cmd.imageId());
        if (actor.isGm()) {
            token.setDescription(description(cmd.description()));
        }
        return BoardEvent.tokenUpdated(mapId, TokenDto.from(tokens.save(token)));
    }

    /** The GM may remove any token; a player only one they own, and only while players may add tokens. */
    public BoardEvent removeToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveTokenCommand cmd) {
        mapFor(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm()) {
            boolean addAllowed = sessions.findById(sessionId).map(GameSession::isPlayersAddTokens).orElse(false);
            if (!addAllowed || !actor.participantId().equals(token.getOwnerParticipantId())) {
                throw Errors.forbidden("You can only remove a token you own");
            }
        }
        tokens.delete(token);
        if (token.getType() == TokenType.PC) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.tokenRemoved(mapId, token.getId());
    }

    public BoardEvent setVision(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetVisionCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        if (cmd.visionRadius() < 0 || cmd.visionRadius() > MAX_VISION_RADIUS) {
            throw Errors.badRequest("Vision must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        token.setVisionRadius(cmd.visionRadius());
        Token saved = tokens.save(token);
        fog.autoRecalculate(mapId);
        return BoardEvent.tokenUpdated(mapId, TokenDto.from(saved));
    }

    // ---- notes (GM only) ----

    /** Places a new booklet on the map. The client supplies the id so it can open the editor immediately. */
    public BoardEvent addNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddNoteCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.id() == null) {
            throw Errors.badRequest("Note id is required");
        }
        if (notes.findByIdAndMapId(cmd.id(), mapId).isPresent()) {
            throw Errors.badRequest("Note already exists");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (notes.countByMapId(mapId) >= MAX_NOTES_PER_MAP) {
            throw Errors.badRequest("Too many notes");
        }
        Note note = notes.save(new Note(cmd.id(), sessionId, mapId, noteTitle(cmd.title()), cmd.x(), cmd.y()));
        return BoardEvent.noteAdded(mapId, NoteDto.from(note));
    }

    public BoardEvent moveNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveNoteCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.noteId() == null) {
            throw Errors.badRequest("Note id is required");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        Note note = notes.findByIdAndMapId(cmd.noteId(), mapId)
                .orElseThrow(() -> Errors.notFound("Note not found"));
        if (cmd.done()) {
            note.setX(cmd.x());
            note.setY(cmd.y());
            notes.save(note);
        }
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        NoteDto moved = new NoteDto(note.getId(), note.getTitle(), note.getPlayerText(), note.getGmText(),
                cmd.x(), cmd.y(), note.isRevealed());
        return BoardEvent.noteMoved(mapId, moved, cmd.done());
    }

    /** Sets a note's title, its player and GM markdown sections, and whether the players can see it yet. */
    public BoardEvent updateNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UpdateNoteCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.noteId() == null) {
            throw Errors.badRequest("Note id is required");
        }
        Note note = notes.findByIdAndMapId(cmd.noteId(), mapId)
                .orElseThrow(() -> Errors.notFound("Note not found"));
        note.setTitle(noteTitle(cmd.title()));
        note.setPlayerText(noteText(cmd.playerText()));
        note.setGmText(noteText(cmd.gmText()));
        note.setRevealed(cmd.revealed());
        return BoardEvent.noteUpdated(mapId, NoteDto.from(notes.save(note)));
    }

    public BoardEvent removeNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveNoteCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.noteId() == null) {
            throw Errors.badRequest("Note id is required");
        }
        Note note = notes.findByIdAndMapId(cmd.noteId(), mapId)
                .orElseThrow(() -> Errors.notFound("Note not found"));
        notes.delete(note);
        return BoardEvent.noteRemoved(mapId, note.getId());
    }

    private static String noteTitle(String title) {
        String trimmed = title == null ? "" : title.trim();
        if (trimmed.isEmpty()) {
            trimmed = "Note";
        }
        if (trimmed.length() > MAX_NOTE_TITLE) {
            throw Errors.badRequest("Note title must be at most " + MAX_NOTE_TITLE + " characters");
        }
        return trimmed;
    }

    private static String noteText(String text) {
        String value = text == null ? "" : text;
        if (value.length() > MAX_NOTE_TEXT) {
            throw Errors.badRequest("Note text is too long");
        }
        return value;
    }

    // ---- fog of war ----

    /** The GM's "Update FoW" button. The resulting fog update is published by the fog service. */
    public void recalculateFog(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        gmMap(actor, sessionId, mapId);
        fog.recalculateNow(mapId);
    }

    /** The GM's "Reset FoW" button: forgets all exploration. The resulting fog update is published by the fog service. */
    public void resetExploration(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        gmMap(actor, sessionId, mapId);
        fog.resetExploration(mapId);
    }

    public BoardEvent addWall(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddWallCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.kind() == null) {
            throw Errors.badRequest("Wall kind is required");
        }
        requireCoordinate(cmd.x1());
        requireCoordinate(cmd.y1());
        requireCoordinate(cmd.x2());
        requireCoordinate(cmd.y2());
        if (Math.hypot(cmd.x2() - cmd.x1(), cmd.y2() - cmd.y1()) < 1) {
            throw Errors.badRequest("Wall is too short");
        }
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        if (walls.countByMapId(mapId) >= MAX_WALLS_PER_MAP) {
            throw Errors.badRequest("Too many walls");
        }
        Wall draft = new Wall(sessionId, mapId, round(cmd.x1()), round(cmd.y1()), round(cmd.x2()), round(cmd.y2()),
                cmd.kind());
        draft.setColor(cmd.color() == null ? null : cmd.color().toLowerCase(Locale.ROOT));
        Wall wall = walls.save(draft);
        fog.autoRecalculate(mapId);
        return BoardEvent.wallAdded(mapId, WallDto.from(wall));
    }

    /** Opens a closed door or closes an open one. */
    public BoardEvent toggleDoor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        if (!wall.isDoor()) {
            throw Errors.badRequest("Only doors can be opened; reveal a secret door first");
        }
        wall.setDoorOpen(!wall.isDoorOpen());
        Wall saved = walls.save(wall);
        fog.autoRecalculate(mapId);
        return BoardEvent.wallUpdated(mapId, WallDto.from(saved));
    }

    /** Reveals a secret door: it then works as a door, which players see once its centre is explored. */
    public BoardEvent revealSecretDoor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        if (wall.getKind() != WallKind.SECRET_DOOR || wall.isRevealed()) {
            throw Errors.badRequest("Only hidden secret doors can be revealed");
        }
        wall.reveal();
        return BoardEvent.wallUpdated(mapId, WallDto.from(walls.save(wall)));
    }

    public BoardEvent removeWall(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        walls.delete(wall);
        fog.autoRecalculate(mapId);
        return BoardEvent.wallRemoved(mapId, wall.getId());
    }

    private Wall findWall(UUID mapId, WallIdCommand cmd) {
        if (cmd.wallId() == null) {
            throw Errors.badRequest("Wall id is required");
        }
        return walls.findByIdAndMapId(cmd.wallId(), mapId)
                .orElseThrow(() -> Errors.notFound("Wall not found"));
    }

    // ---- drawing ----

    /**
     * The GM can always draw; players only when the GM allows it. What a player draws is marked as theirs so it
     * can be cleared separately.
     */
    public BoardEvent addStroke(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddStrokeCommand cmd) {
        requireMayDraw(actor, sessionId, mapId);
        requireColor(cmd.color());
        if (!Double.isFinite(cmd.width()) || cmd.width() < 0.5) {
            throw Errors.badRequest("Stroke width must be at least 0.5");
        }
        List<Double> points = cmd.points();
        if (points == null || points.size() < 2 || points.size() % 2 != 0 || points.size() > MAX_STROKE_VALUES) {
            throw Errors.badRequest("Invalid stroke points");
        }
        points.forEach(BoardService::requireCoordinate);
        if (strokes.countByMapId(mapId) >= MAX_STROKES_PER_MAP) {
            throw Errors.badRequest("Too many strokes; clear the drawing first");
        }
        if (!actor.isGm() && strokes.countByMapIdAndPlayerDrawnTrue(mapId) >= MAX_PLAYER_STROKES_PER_MAP) {
            throw Errors.badRequest("Too many player drawings; clear them first");
        }
        String serialized = points.stream().map(d -> Double.toString(round(d))).collect(Collectors.joining(","));
        Stroke stroke = strokes.save(new Stroke(sessionId, mapId, cmd.color(), cmd.width(), serialized, !actor.isGm()));
        return BoardEvent.strokeAdded(mapId, StrokeDto.from(stroke));
    }

    /**
     * The GM erases any drawing. Players, when they may draw, erase drawings made by players (any player's), never
     * the GM's.
     */
    public BoardEvent eraseStroke(ParticipantPrincipal actor, UUID sessionId, UUID mapId, EraseStrokeCommand cmd) {
        requireMayDraw(actor, sessionId, mapId);
        if (cmd.strokeId() == null) {
            throw Errors.badRequest("Stroke id is required");
        }
        if (actor.isGm()) {
            if (strokes.deleteByIdAndMapId(cmd.strokeId(), mapId) == 0) {
                throw Errors.notFound("Stroke not found");
            }
        } else if (strokes.deleteByIdAndMapIdAndPlayerDrawnTrue(cmd.strokeId(), mapId) == 0) {
            if (strokes.findById(cmd.strokeId()).filter(s -> s.getMapId().equals(mapId)).isPresent()) {
                throw Errors.forbidden("Players can only erase drawings made by players");
            }
            throw Errors.notFound("Stroke not found");
        }
        return BoardEvent.strokeErased(mapId, cmd.strokeId());
    }

    /** GM only: removes every drawing, the GM's and the players'. */
    public BoardEvent clearStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        gmMap(actor, sessionId, mapId);
        strokes.deleteByMapId(mapId);
        return BoardEvent.strokesCleared(mapId);
    }

    /** The GM, and players when they may draw: removes all drawings made by players, and nothing else. */
    public BoardEvent clearPlayerStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        requireMayDraw(actor, sessionId, mapId);
        strokes.deleteByMapIdAndPlayerDrawnTrue(mapId);
        return BoardEvent.playerStrokesCleared(mapId);
    }

    // ---- validation ----

    /**
     * The map a participant works on. Players cannot even tell that a map they have not been shown exists.
     */
    private GameMap mapFor(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Access.requireMember(actor, sessionId);
        GameMap map = mapId == null ? null : maps.findByIdAndSessionId(mapId, sessionId).orElse(null);
        if (map == null || (!actor.isGm() && !map.isRevealed())) {
            throw Errors.notFound("Map not found");
        }
        return map;
    }

    private GameMap gmMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Access.requireGm(actor, sessionId);
        return mapFor(actor, sessionId, mapId);
    }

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

    private void requireMayDraw(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        mapFor(actor, sessionId, mapId);
        if (!actor.isGm() && !sessions.findById(sessionId).map(GameSession::isPlayersDraw).orElse(false)) {
            throw Errors.forbidden("The game master has not allowed players to draw");
        }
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

    /** Trims a description and caps it at 2000 characters (the database column limit). */
    private static String description(String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.strip();
        return trimmed.length() > 2000 ? trimmed.substring(0, 2000) : trimmed;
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
