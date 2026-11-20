package se.eris.rrpg.remoterpg.service;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignState;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.MapObject;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenState;
import se.eris.rrpg.remoterpg.domain.Wall;
import se.eris.rrpg.remoterpg.domain.WallKind;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.dto.AddStrokeCommand;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.AddWallCommand;
import se.eris.rrpg.remoterpg.dto.AddWallsCommand;
import se.eris.rrpg.remoterpg.dto.AddNoteCommand;
import se.eris.rrpg.remoterpg.dto.AddObjectCommand;
import se.eris.rrpg.remoterpg.dto.DuplicateObjectCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.SpotDto;
import se.eris.rrpg.remoterpg.dto.EraseStrokeCommand;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapObjectDto;
import se.eris.rrpg.remoterpg.dto.MoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.MoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.RemoveObjectCommand;
import se.eris.rrpg.remoterpg.dto.ReorderObjectsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateObjectCommand;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.PingCommand;
import se.eris.rrpg.remoterpg.dto.PingDto;
import se.eris.rrpg.remoterpg.dto.RemoveNoteCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.UpdateNoteCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.SetActedCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenStateCommand;
import se.eris.rrpg.remoterpg.dto.StatesCommand;
import se.eris.rrpg.remoterpg.dto.SetTurnCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.TurnsCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.dto.WallIdCommand;
import se.eris.rrpg.remoterpg.dto.EraseWallPieceCommand;
import se.eris.rrpg.remoterpg.fog.Segment;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.CampaignStateRepository;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.MapObjectRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;

/**
 * Validates and applies board commands. The server is authoritative: who may do what is decided here,
 * never by the client.
 */
@Service
@Transactional
public class BoardService {

    static final double MAX_COORDINATE = 100_000;
    static final int MAX_STROKE_VALUES = 4_000;
    /** The widest stroke, in map pixels: about fourteen squares, as wide as the pen's widest setting. */
    public static final double MAX_STROKE_WIDTH = 1_000;
    static final int MAX_STROKES_PER_MAP = 5_000;
    public static final int MAX_PLAYER_STROKES_PER_MAP = 1_000;
    static final int MAX_TOKENS_PER_MAP = 500;
    public static final int MAX_TOKENS_PER_PLAYER = 10;
    static final int MAX_WALLS_PER_MAP = 2_000;
    static final int MAX_WALLS_PER_COMMAND = 128;
    static final int MAX_TURN = 9_999;
    /** The most turns a state can be set for. */
    static final int MAX_STATE_TURNS = 99;
    static final int MAX_VISION_RADIUS = 30;
    public static final int MAX_NOTES_PER_MAP = 200;
    static final int MAX_NOTE_TITLE = 100;
    static final int MAX_NOTE_TEXT = 10_000;
    static final int MAX_OBJECTS_PER_MAP = 500;
    static final double MIN_OBJECT_SIZE = 0.1;
    static final double MAX_OBJECT_SIZE = 50;
    private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$");
    private static final Pattern WALL_COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final ParticipantRepository participants;
    private final StoredImageRepository images;
    private final GameSessionRepository sessions;
    private final GameMapRepository maps;
    private final WallRepository walls;
    private final NoteRepository notes;
    private final MapObjectRepository objects;
    private final FogService fog;
    private final CampaignStateRepository campaignStates;
    private final CharacterSheets sheets;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    /** Puts deleted entities back with their own ids (see {@link #restore}). */
    @PersistenceContext
    private EntityManager entityManager;

    public BoardService(TokenRepository tokens, StrokeRepository strokes, ParticipantRepository participants,
                        StoredImageRepository images, GameSessionRepository sessions, GameMapRepository maps,
                        WallRepository walls, NoteRepository notes, MapObjectRepository objects, FogService fog,
                        CampaignStateRepository campaignStates, CharacterSheets sheets, UndoStash undo) {
        this.undo = undo;
        this.campaignStates = campaignStates;
        this.sheets = sheets;
        this.sessions = sessions;
        this.maps = maps;
        this.walls = walls;
        this.notes = notes;
        this.objects = objects;
        this.fog = fog;
        this.tokens = tokens;
        this.strokes = strokes;
        this.participants = participants;
        this.images = images;
    }

    // ---- tokens ----

    /**
     * The GM can add any token. When the GM allows it, a player can add PC tokens for themselves: the type, owner,
     * and picture are then decided by the server, not by the command. A sheet in the command becomes the new
     * character's sheet, at full HP.
     */
    public BoardEvent addToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddTokenCommand cmd) {
        mapFor(actor, sessionId, mapId);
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
            boolean allowed = sessions.findById(sessionId).map(s -> s.getRules().playersAddTokens()).orElse(false);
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
        token.setDescription(sheets.create(actor, sessionId, token.getCharacterId(), cmd.sheet(), cmd.description()));
        token.getWeapons().addAll(sheets.weapons(token.getCharacterId()));
        token = tokens.save(token);
        if (type == TokenType.PC) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.tokenAdded(mapId, TokenDto.from(token));
    }

    /** Distance in board pixels between copies placed in one go, so they do not land on top of each other. */
    static final double COPY_SPREAD = 80;

    /**
     * Where the {@code i}th of {@code count} copies goes when they are spread from (x, y): side by side to the right,
     * in rows as wide as fit before the edge of where anything can be placed, the rows going down, or up when they
     * would pass the bottom edge.
     */
    static SpotDto spread(double x, double y, int i, int count) {
        int perRow = (int) Math.max(1, Math.floor((MAX_COORDINATE - x) / COPY_SPREAD) + 1);
        int rows = (count + perRow - 1) / perRow;
        double down = y + (rows - 1) * COPY_SPREAD <= MAX_COORDINATE ? COPY_SPREAD : -COPY_SPREAD;
        return new SpotDto(x + (i % perRow) * COPY_SPREAD, y + (double) (i / perRow) * down);
    }

    /**
     * GM only: copies tokens from the campaign's other maps onto this one, keeping their look, owner and picture. A copy
     * belongs to the same character as its source, so it shares its sheet and description; a character already on this
     * map is not copied again. Copied NPCs start hidden from the players, like new ones. Each goes to its place in
     * {@code positions} when given, else they go side by side from {@code (x, y)}.
     */
    public List<BoardEvent> copyTokens(ParticipantPrincipal actor, UUID sessionId, UUID mapId, CopyTokensCommand cmd) {
        gmMap(actor, sessionId, mapId);
        List<UUID> ids = cmd.tokenIds() == null ? List.of() : cmd.tokenIds();
        if (ids.size() > MAX_TOKENS_PER_MAP) {
            throw Errors.badRequest("Too many tokens");
        }
        if (ids.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("Token id is required");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        List<SpotDto> positions = cmd.positions();
        if (positions != null) {
            if (positions.size() != ids.size() || positions.stream().anyMatch(Objects::isNull)) {
                throw Errors.badRequest("A position is needed for every token");
            }
            positions.forEach(p -> {
                requireCoordinate(p.x());
                requireCoordinate(p.y());
            });
        }
        List<Token> here = tokens.findByMapIdOrderByCreatedAt(mapId);
        Set<UUID> present = here.stream().map(Token::getCharacterId).collect(Collectors.toCollection(HashSet::new));
        List<Token> sources = tokens.findAllById(ids).stream()
                .filter(t -> t.getSessionId().equals(sessionId) && !t.getMapId().equals(mapId))
                .sorted(Comparator.comparingInt(t -> ids.indexOf(t.getId())))
                .filter(t -> present.add(t.getCharacterId()))
                .toList();
        if (here.size() + sources.size() > MAX_TOKENS_PER_MAP) {
            throw Errors.badRequest("Too many tokens");
        }
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < sources.size(); i++) {
            Token source = sources.get(i);
            SpotDto spot = positions == null ? spread(cmd.x(), cmd.y(), i, sources.size())
                    : positions.get(ids.indexOf(source.getId()));
            Token copy = new Token(sessionId, mapId, source.getType(), source.getLabel(), spot.x(), spot.y(),
                    source.getColor(), source.getOwnerParticipantId(), source.getImageId());
            copy.setCharacterId(source.getCharacterId());
            copy.setDescription(source.getDescription());
            copy.setRotation(source.getRotation());
            source.getWounds().forEach(w -> copy.getWounds().add(
                    new TokenWound(w.getName(), w.getCurrentHp(), w.getMaxHp())));
            source.getWeapons().forEach(w -> copy.getWeapons().add(
                    new TokenWeapon(w.getName(), w.getStats())));
            events.add(BoardEvent.tokenAdded(mapId, TokenDto.from(tokens.save(copy))));
        }
        if (sources.stream().anyMatch(t -> t.getType() == TokenType.PC)) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    public BoardEvent moveToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveTokenCommand cmd) {
        mapFor(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (cmd.rotation() != null && !Double.isFinite(cmd.rotation())) {
            throw Errors.badRequest("Rotation out of range");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm() && !mayMove(actor, sessionId, token)) {
            throw Errors.forbidden("You can only move your own PC token");
        }
        double rotation = cmd.rotation() == null ? token.getRotation() : rotation(cmd.rotation());
        if (cmd.done()) {
            boolean moved = token.getX() != cmd.x() || token.getY() != cmd.y();
            token.setX(cmd.x());
            token.setY(cmd.y());
            token.setRotation(rotation);
            tokens.save(token);
            // Vision is all round, so only moving a PC changes what the players see, not turning it.
            if (moved && token.getType() == TokenType.PC) {
                fog.autoRecalculate(mapId);
            }
        }
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        return BoardEvent.tokenMoved(mapId, TokenDto.from(token).placed(cmd.x(), cmd.y(), rotation), cmd.done());
    }

    static final int MIN_DOOR_THICKNESS = 4;
    static final int MAX_DOOR_THICKNESS = 40;

    public BoardEvent updateSettings(ParticipantPrincipal actor, UUID sessionId, SessionSettings cmd) {
        Access.requireGm(actor, sessionId);
        if (cmd.doorThickness() < MIN_DOOR_THICKNESS || cmd.doorThickness() > MAX_DOOR_THICKNESS) {
            throw Errors.badRequest("The door thickness must be between " + MIN_DOOR_THICKNESS + " and "
                    + MAX_DOOR_THICKNESS + " pixels");
        }
        GameSession session = sessions.findForUpdate(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        session.setRules(session.getRules().withPlayersMoveAnyPc(cmd.playersMoveAnyPc())
                .withPlayersAddTokens(cmd.playersAddTokens()).withPlayersDraw(cmd.playersDraw())
                .withDoorThickness(cmd.doorThickness()));
        return BoardEvent.settingsChanged(settingsOf(session));
    }

    public static SessionSettings settingsOf(GameSession session) {
        CampaignRules rules = session.getRules();
        return new SessionSettings(rules.playersMoveAnyPc(), rules.playersAddTokens(), rules.playersDraw(),
                rules.doorThickness());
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
     * Renames a token and sets its color and picture. The GM may edit any token; a player only a token they own. The
     * description is its character's, set with the sheet.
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
            boolean addAllowed = sessions.findById(sessionId).map(s -> s.getRules().playersAddTokens())
                    .orElse(false);
            if (!addAllowed || !actor.participantId().equals(token.getOwnerParticipantId())) {
                throw Errors.forbidden("You can only remove a token you own");
            }
        }
        UndoStash.Deleted kept = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        if (kept != null) {
            sheets.orphanedWithout(token).ifPresent(kept.sheets::add);
        }
        tokens.delete(token);
        tokens.flush();
        sheets.deleteOrphans(sessionId);
        if (kept != null) {
            // Detached by now: plain lists keep what it was in, had and was hurt in, for putting it back.
            token.setStates(new ArrayList<>(token.getStates()));
            token.setWounds(new ArrayList<>(token.getWounds()));
            token.setWeapons(new ArrayList<>(token.getWeapons()));
            kept.tokens.add(token);
        }
        if (token.getType() == TokenType.PC) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.tokenRemoved(mapId, token.getId());
    }

    /** GM only: reveals an NPC to the players, or hides it from them again. PCs are always known to the players. */
    public BoardEvent setTokenRevealed(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RevealTokenCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (token.getType() != TokenType.NPC) {
            throw Errors.badRequest("Only NPC tokens can be hidden from the players");
        }
        token.setRevealed(cmd.revealed());
        return BoardEvent.tokenUpdated(mapId, TokenDto.from(tokens.save(token)));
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

    // ---- turns ----

    /**
     * Turns turn tracking on or off (GM). Turning it on starts at Turn 1 with nobody having acted, except those in a
     * state that keeps them from acting.
     */
    public List<BoardEvent> setTurnsEnabled(ParticipantPrincipal actor, UUID sessionId, UUID mapId, TurnsCommand cmd) {
        GameMap map = gmMap(actor, sessionId, mapId);
        if (cmd == null) {
            throw Errors.badRequest("Turns setting is required");
        }
        if (cmd.enabled() == map.isTurnsEnabled()) {
            return List.of(BoardEvent.mapUpdated(MapDto.from(map)));
        }
        map.setTurnsEnabled(cmd.enabled());
        List<BoardEvent> events = new ArrayList<>();
        if (cmd.enabled()) {
            map.setTurn(1);
            events.addAll(resetActed(map));
        }
        events.addFirst(BoardEvent.mapUpdated(MapDto.from(maps.save(map))));
        return events;
    }

    /**
     * The New turn button (GM): the counter moves on by one, the states that last turns count down, and nobody has
     * acted any more, except those still in a state that keeps them from acting.
     */
    public List<BoardEvent> nextTurn(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        GameMap map = turnsMap(gmMap(actor, sessionId, mapId));
        if (map.getTurn() >= MAX_TURN) {
            throw Errors.badRequest("Turn must be between 1 and " + MAX_TURN);
        }
        map.setTurn(map.getTurn() + 1);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.mapUpdated(MapDto.from(maps.save(map))));
        Set<UUID> noAction = noActionStates(map);
        for (Token token : tokens.findByMapIdForUpdate(mapId)) {
            boolean wasActed = token.isActed();
            boolean changed = countDownStates(token);
            token.setActed(heldBack(token, noAction));
            if (changed || token.isActed() != wasActed) {
                events.add(BoardEvent.tokenUpdated(mapId, TokenDto.from(tokens.save(token))));
            }
        }
        return events;
    }

    /** One turn less for each of the token's states that lasts turns; those that run out are cleared. */
    private static boolean countDownStates(Token token) {
        boolean changed = false;
        for (Iterator<TokenState> it = token.getStates().iterator(); it.hasNext(); ) {
            TokenState state = it.next();
            if (state.getTurnsLeft() != null) {
                changed = true;
                if (state.getTurnsLeft() <= 1) {
                    it.remove();
                } else {
                    state.setTurnsLeft(state.getTurnsLeft() - 1);
                }
            }
        }
        return changed;
    }

    /** Corrects the turn counter (GM); who has acted is left alone. */
    public BoardEvent setTurn(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetTurnCommand cmd) {
        GameMap map = turnsMap(gmMap(actor, sessionId, mapId));
        if (cmd == null) {
            throw Errors.badRequest("Turn is required");
        }
        requireTurn(cmd.turn());
        map.setTurn(cmd.turn());
        return BoardEvent.mapUpdated(MapDto.from(maps.save(map)));
    }

    /** Marks a PC or NPC as having acted this turn, or not. The GM marks any token, a player only those they control. */
    public BoardEvent setActed(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetActedCommand cmd) {
        turnsMap(mapFor(actor, sessionId, mapId));
        if (cmd == null || cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm() && !actor.participantId().equals(token.getOwnerParticipantId())) {
            throw Errors.forbidden("You can only mark your own token");
        }
        token.setActed(cmd.acted());
        return BoardEvent.tokenUpdated(mapId, TokenDto.from(tokens.save(token)));
    }

    /**
     * Turns the PC/NPC states on a map on or off, and whether their turns left are for the GM only (GM). The tokens keep
     * their states while they are off. Showing or hiding the turns left resends the tokens that have any, so the
     * players get or lose them. Turning them on while turns are tracked marks those in a state that keeps them from
     * acting as having acted.
     */
    public List<BoardEvent> setStatesEnabled(ParticipantPrincipal actor, UUID sessionId, UUID mapId, StatesCommand cmd) {
        GameMap map = gmMap(actor, sessionId, mapId);
        if (cmd == null || (cmd.enabled() == null && cmd.turnsGmOnly() == null)) {
            throw Errors.badRequest("States setting is required");
        }
        boolean switchedOn = Boolean.TRUE.equals(cmd.enabled()) && !map.isStatesEnabled();
        if (cmd.enabled() != null) {
            map.setStatesEnabled(cmd.enabled());
        }
        boolean turnsShownChanged = cmd.turnsGmOnly() != null && cmd.turnsGmOnly() != map.isStateTurnsGmOnly();
        if (cmd.turnsGmOnly() != null) {
            map.setStateTurnsGmOnly(cmd.turnsGmOnly());
        }
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.mapUpdated(MapDto.from(maps.save(map))));
        if (turnsShownChanged) {
            fog.mapChanged(map);
            tokens.findByMapIdOrderByCreatedAt(mapId).stream()
                    .filter(t -> t.getStates().stream().anyMatch(s -> s.getTurnsLeft() != null))
                    .forEach(t -> events.add(BoardEvent.tokenUpdated(mapId, TokenDto.from(t))));
        }
        if (switchedOn && map.isTurnsEnabled()) {
            Set<UUID> noAction = noActionStates(map);
            for (Token token : tokens.findByMapIdOrderByCreatedAt(mapId)) {
                if (!token.isActed() && heldBack(token, noAction)) {
                    token.setActed(true);
                    events.removeIf(e -> e.token() != null && e.token().id().equals(token.getId()));
                    events.add(BoardEvent.tokenUpdated(mapId, TokenDto.from(tokens.save(token))));
                }
            }
        }
        return events;
    }

    /**
     * Puts a PC or NPC in a campaign state or takes it out of it: the GM any, a player those they control. Setting a
     * state it is already in replaces its number of turns. Put in a state that keeps it from acting, on a map that
     * tracks turns, it is marked as having acted; taken out of it, it keeps the mark until the next turn.
     */
    public BoardEvent setTokenState(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetTokenStateCommand cmd) {
        GameMap map = mapFor(actor, sessionId, mapId);
        if (!map.isStatesEnabled()) {
            throw Errors.badRequest("States are not used on this map");
        }
        if (cmd == null || cmd.tokenId() == null || cmd.stateId() == null) {
            throw Errors.badRequest("Token and state are required");
        }
        Token token = tokens.findForUpdate(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm() && !actor.participantId().equals(token.getOwnerParticipantId())) {
            throw Errors.forbidden("You can only change the states of your own token");
        }
        CampaignState state = campaignStates.findById(cmd.stateId())
                .filter(s -> s.getSessionId().equals(sessionId))
                .orElseThrow(() -> Errors.notFound("State not found"));
        token.getStates().removeIf(s -> s.getStateId().equals(state.getId()));
        if (cmd.on()) {
            if (cmd.turns() != null) {
                if (!state.isHasDuration()) {
                    throw Errors.badRequest(state.getName() + " cannot last a number of turns");
                }
                if (!map.isTurnsEnabled()) {
                    throw Errors.badRequest("Turns are not tracked on this map");
                }
                if (cmd.turns() < 1 || cmd.turns() > MAX_STATE_TURNS) {
                    throw Errors.badRequest("Turns must be between 1 and " + MAX_STATE_TURNS);
                }
            }
            token.getStates().add(new TokenState(state.getId(), cmd.turns()));
            if (!state.isMayAct() && map.isTurnsEnabled()) {
                token.setActed(true);
            }
        }
        return BoardEvent.tokenUpdated(mapId, TokenDto.from(tokens.save(token)));
    }

    public static void requireTurn(int turn) {
        if (turn < 1 || turn > MAX_TURN) {
            throw Errors.badRequest("Turn must be between 1 and " + MAX_TURN);
        }
    }

    private static GameMap turnsMap(GameMap map) {
        if (!map.isTurnsEnabled()) {
            throw Errors.badRequest("Turns are not tracked on this map");
        }
        return map;
    }

    /**
     * Clears every acted mark on the map, except on those in a state that keeps them from acting, who get one; an update
     * for each token that changed.
     */
    private List<BoardEvent> resetActed(GameMap map) {
        Set<UUID> noAction = noActionStates(map);
        List<BoardEvent> events = new ArrayList<>();
        for (Token token : tokens.findByMapIdOrderByCreatedAt(map.getId())) {
            boolean acted = heldBack(token, noAction);
            if (token.isActed() != acted) {
                token.setActed(acted);
                events.add(BoardEvent.tokenUpdated(map.getId(), TokenDto.from(tokens.save(token))));
            }
        }
        return events;
    }

    /** The campaign's states that keep a PC/NPC from acting, if the map uses states (none otherwise). */
    private Set<UUID> noActionStates(GameMap map) {
        if (!map.isStatesEnabled()) {
            return Set.of();
        }
        return campaignStates.findBySessionIdOrderBySortOrder(map.getSessionId()).stream()
                .filter(s -> !s.isMayAct())
                .map(CampaignState::getId)
                .collect(Collectors.toSet());
    }

    private static boolean heldBack(Token token, Set<UUID> noAction) {
        return token.getStates().stream().anyMatch(s -> noAction.contains(s.getStateId()));
    }

    // ---- notes (GM only) ----

    /** Places a new booklet on the map. The client supplies the id so it can open the editor immediately. */
    public BoardEvent addNote(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddNoteCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.id() == null) {
            throw Errors.badRequest("Note id is required");
        }
        // Any note at all, on any map of any campaign: saving with a taken id would overwrite that note and move it here.
        if (notes.existsById(cmd.id())) {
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

    /** Sets a note's title, its player and GM Markdown sections, and whether the players can see it yet. */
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
        keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.notes.add(note));
        return BoardEvent.noteRemoved(mapId, note.getId());
    }

    static String noteTitle(String title) {
        String trimmed = title == null ? "" : title.trim();
        if (trimmed.isEmpty()) {
            trimmed = "Note";
        }
        if (trimmed.length() > MAX_NOTE_TITLE) {
            throw Errors.badRequest("Note title must be at most " + MAX_NOTE_TITLE + " characters");
        }
        return trimmed;
    }

    static String noteText(String text) {
        String value = text == null ? "" : text;
        if (value.length() > MAX_NOTE_TEXT) {
            throw Errors.badRequest("Note text is too long");
        }
        return value;
    }

    // ---- objects ----

    /**
     * GM only: places an object, with or without an image, on the map, on top of the other objects. New objects are hidden from the players, and
     * only the GM moves them.
     */
    public BoardEvent addObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddObjectCommand cmd) {
        gmMap(actor, sessionId, mapId);
        String name = objectName(cmd.name());
        requireImage(sessionId, cmd.imageId());
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        if (objects.countByMapId(mapId) >= MAX_OBJECTS_PER_MAP) {
            throw Errors.badRequest("Too many objects");
        }
        double width = objectSize(cmd.width());
        MapObject object = new MapObject(sessionId, mapId, name, cmd.imageId(), cmd.x(), cmd.y(), width,
                cmd.round() ? width : objectSize(cmd.height()), objects.maxStackOrder(mapId) + 1);
        object.setRound(cmd.round());
        if (cmd.color() != null) {
            object.setColor(cmd.color().toLowerCase(Locale.ROOT));
        }
        object.setDescription(description(cmd.description()));
        object = objects.save(object);
        return BoardEvent.objectAdded(mapId, MapObjectDto.from(object));
    }

    /**
     * GM only: a copy of an object, with everything but its id, one square right of and below it (as far as the
     * coordinates allow) and on top of the other objects. It shows the same picture, not a copy of it, and starts
     * hidden from the players, like any new object.
     */
    public BoardEvent duplicateObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                      DuplicateObjectCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        MapObject original = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        if (objects.countByMapId(mapId) >= MAX_OBJECTS_PER_MAP) {
            throw Errors.badRequest("Too many objects");
        }
        MapObject copy = new MapObject(sessionId, mapId, original.getName(), original.getImageId(),
                offset(original.getX()), offset(original.getY()), original.getWidth(), original.getHeight(),
                objects.maxStackOrder(mapId) + 1);
        copy.setDescription(original.getDescription());
        copy.setColor(original.getColor());
        copy.setRotation(original.getRotation());
        copy.setPlayersCanMove(original.isPlayersCanMove());
        copy.setBlocksVision(original.isBlocksVision());
        copy.setVisionLimit(original.getVisionLimit());
        copy.setOpacity(original.getOpacity());
        copy.setRound(original.isRound());
        copy = objects.save(copy);
        if (copy.affectsVision()) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.objectAdded(mapId, MapObjectDto.from(copy));
    }

    /** A coordinate one square further on, kept within the allowed range. */
    private static double offset(double coordinate) {
        return Math.min(coordinate + SQUARE, MAX_COORDINATE);
    }

    /**
     * GM only: restacks the map's objects. The command lists every object, the top one first; an update goes out for
     * each object whose place changed.
     */
    public List<BoardEvent> reorderObjects(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                           ReorderObjectsCommand cmd) {
        gmMap(actor, sessionId, mapId);
        List<MapObject> all = objects.findByMapIdOrderByStackOrderAscCreatedAtAsc(mapId);
        List<UUID> topFirst = cmd.objectIds() == null ? List.of() : cmd.objectIds();
        Map<UUID, MapObject> byId = all.stream().collect(Collectors.toMap(MapObject::getId, o -> o));
        if (topFirst.size() != all.size() || !byId.keySet().equals(new HashSet<>(topFirst))) {
            throw Errors.badRequest("The object list is out of date");
        }
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < topFirst.size(); i++) {
            MapObject object = byId.get(topFirst.get(i));
            int stackOrder = topFirst.size() - i;
            if (object.getStackOrder() != stackOrder) {
                object.setStackOrder(stackOrder);
                objects.save(object);
                events.add(BoardEvent.objectUpdated(mapId, MapObjectDto.from(object)));
            }
        }
        return events;
    }

    /**
     * Moves and turns an object. The GM always may; a player only when the GM lets players move it, and they can see
     * it.
     */
    public BoardEvent moveObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveObjectCommand cmd) {
        mapFor(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        if (!Double.isFinite(cmd.rotation())) {
            throw Errors.badRequest("Rotation out of range");
        }
        MapObject object = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        if (!actor.isGm() && !(object.isPlayersCanMove()
                && fog.context(mapId).objectVisible(MapObjectDto.from(object)))) {
            throw Errors.forbidden("The game master has not allowed players to move this object");
        }
        double rotation = rotation(cmd.rotation());
        if (cmd.done()) {
            object.setX(cmd.x());
            object.setY(cmd.y());
            object.setRotation(rotation);
            objects.save(object);
            if (object.affectsVision()) {
                fog.autoRecalculate(mapId);
            }
        }
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        return BoardEvent.objectMoved(mapId, MapObjectDto.from(object).placed(cmd.x(), cmd.y(), rotation), cmd.done());
    }

    /**
     * GM only: name, description, picture, size, whether players may move it, whether they can see it, whether it
     * blocks the view, its form (rectangle or round), and its color.
     */
    public BoardEvent updateObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UpdateObjectCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        MapObject object = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        String name = objectName(cmd.name());
        requireImage(sessionId, cmd.imageId());
        if (cmd.color() != null) {
            requireColor(cmd.color());
        }
        double width = objectSize(cmd.width());
        double height = cmd.round() ? width : objectSize(cmd.height());
        Integer visionLimit = visionLimit(cmd.visionLimit());
        boolean affectsVision = cmd.blocksVision() || visionLimit != null;
        boolean viewChanged = object.isBlocksVision() != cmd.blocksVision()
                || !Objects.equals(object.getVisionLimit(), visionLimit)
                || (affectsVision && (object.getWidth() != width || object.getHeight() != height
                || object.isRound() != cmd.round()));
        object.setName(name);
        object.setImageId(cmd.imageId());
        object.setWidth(width);
        object.setHeight(height);
        object.setPlayersCanMove(cmd.playersCanMove());
        object.setRevealed(cmd.revealed());
        object.setBlocksVision(cmd.blocksVision());
        object.setVisionLimit(visionLimit);
        object.setRound(cmd.round());
        if (cmd.color() != null) {
            object.setColor(cmd.color().toLowerCase(Locale.ROOT));
        }
        if (cmd.description() != null) {
            object.setDescription(description(cmd.description()));
        }
        if (cmd.opacity() != null) {
            object.setOpacity(opacity(cmd.opacity()));
        }
        MapObject saved = objects.save(object);
        if (viewChanged) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.objectUpdated(mapId, MapObjectDto.from(saved));
    }

    public BoardEvent removeObject(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveObjectCommand cmd) {
        gmMap(actor, sessionId, mapId);
        if (cmd.objectId() == null) {
            throw Errors.badRequest("Object id is required");
        }
        MapObject object = objects.findByIdAndMapId(cmd.objectId(), mapId)
                .orElseThrow(() -> Errors.notFound("Object not found"));
        objects.delete(object);
        keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.objects.add(object));
        if (object.affectsVision()) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.objectRemoved(mapId, object.getId());
    }

    static String objectName(String name) {
        String trimmed = name == null ? "" : name.trim();
        if (trimmed.isEmpty() || trimmed.length() > 50) {
            throw Errors.badRequest("Object name must be 1-50 characters");
        }
        return trimmed;
    }

    /** A width or height in squares, kept to two decimals. */
    static double objectSize(double squares) {
        if (!Double.isFinite(squares) || squares < MIN_OBJECT_SIZE || squares > MAX_OBJECT_SIZE) {
            throw Errors.badRequest("Object size must be between " + MIN_OBJECT_SIZE + " and " + MAX_OBJECT_SIZE
                    + " squares");
        }
        return Math.round(squares * 100) / 100.0;
    }

    /** How opaque an object is drawn, from 0.1 to 1, kept to two decimals. */
    static double opacity(double opacity) {
        if (!Double.isFinite(opacity) || opacity < 0.1 || opacity > 1) {
            throw Errors.badRequest("Opacity must be between 0.1 and 1");
        }
        return Math.round(opacity * 100) / 100.0;
    }

    /** How far a PC sees inside darkness, in squares, or null for an object that is not darkness. */
    static Integer visionLimit(Integer squares) {
        if (squares != null && (squares < 0 || squares > MAX_VISION_RADIUS)) {
            throw Errors.badRequest("Vision in darkness must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        return squares;
    }

    /** Any angle in degrees, as 0 (inclusive) to 360 (exclusive), kept to two decimals. */
    static double rotation(double degrees) {
        double normalized = Math.round(degrees * 100) / 100.0 % 360;
        return normalized < 0 ? normalized + 360 : normalized;
    }

    /** An object's image must belong to the campaign; an object without one is drawn as a plain shape. */
    private void requireImage(UUID sessionId, UUID imageId) {
        if (imageId != null && !images.existsByIdAndSessionId(imageId, sessionId)) {
            throw Errors.badRequest("Unknown image");
        }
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
        requireWallKindAndColor(cmd.kind(), cmd.color());
        requireWallSegment(cmd.x1(), cmd.y1(), cmd.x2(), cmd.y2());
        if (walls.countByMapId(mapId) >= MAX_WALLS_PER_MAP) {
            throw Errors.badRequest("Too many walls");
        }
        Wall wall = walls.save(withId(newWall(sessionId, mapId, cmd.x1(), cmd.y1(), cmd.x2(), cmd.y2(), cmd.kind(),
                cmd.color()), cmd.id()));
        fog.autoRecalculate(mapId);
        return BoardEvent.wallAdded(mapId, WallDto.from(wall));
    }

    /** Adds all segments or none, recalculating the fog once; one event per segment. */
    public List<BoardEvent> addWalls(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddWallsCommand cmd) {
        gmMap(actor, sessionId, mapId);
        requireWallKindAndColor(cmd.kind(), cmd.color());
        List<AddWallsCommand.WallSegment> segments = cmd.segments();
        if (segments == null || segments.isEmpty()) {
            throw Errors.badRequest("Walls are required");
        }
        if (segments.size() > MAX_WALLS_PER_COMMAND) {
            throw Errors.badRequest("Too many walls at once");
        }
        for (AddWallsCommand.WallSegment s : segments) {
            if (s == null) {
                throw Errors.badRequest("Wall is required");
            }
            requireWallSegment(s.x1(), s.y1(), s.x2(), s.y2());
        }
        if (walls.countByMapId(mapId) + segments.size() > MAX_WALLS_PER_MAP) {
            throw Errors.badRequest("Too many walls");
        }
        List<BoardEvent> events = new ArrayList<>();
        for (AddWallsCommand.WallSegment s : segments) {
            Wall wall = walls.save(withId(newWall(sessionId, mapId, s.x1(), s.y1(), s.x2(), s.y2(), cmd.kind(),
                    cmd.color()), s.id()));
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(wall)));
        }
        fog.autoRecalculate(mapId);
        return events;
    }

    private void requireWallKindAndColor(WallKind kind, String color) {
        if (kind == null) {
            throw Errors.badRequest("Wall kind is required");
        }
        if (color != null) {
            requireWallColor(color);
        }
    }

    private void requireWallSegment(double x1, double y1, double x2, double y2) {
        requireCoordinate(x1);
        requireCoordinate(y1);
        requireCoordinate(x2);
        requireCoordinate(y2);
        if (Math.hypot(x2 - x1, y2 - y1) < 1) {
            throw Errors.badRequest("Wall is too short");
        }
    }

    private Wall newWall(UUID sessionId, UUID mapId, double x1, double y1, double x2, double y2, WallKind kind,
                         String color) {
        Wall wall = new Wall(sessionId, mapId, round(x1), round(y1), round(x2), round(y2), kind);
        wall.setColor(color == null ? null : color.toLowerCase(Locale.ROOT));
        return wall;
    }

    /** Opens a closed door or window, or closes an open one. */
    public BoardEvent toggleDoor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, WallIdCommand cmd) {
        gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, cmd);
        if (!wall.isOpenable()) {
            throw Errors.badRequest("Only doors and windows can be opened; reveal a secret door first");
        }
        wall.setDoorOpen(!wall.isDoorOpen());
        Wall saved = walls.save(wall);
        fog.autoRecalculate(mapId);
        return BoardEvent.wallUpdated(mapId, WallDto.from(saved));
    }

    /** Reveals a secret door: it then works as a door, which players see once its center is explored. */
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
        keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.walls.add(wall));
        fog.autoRecalculate(mapId);
        return BoardEvent.wallRemoved(mapId, wall.getId());
    }

    /**
     * Erases only the stretch of a plain wall around a point, between the nearest places where other walls, doors or
     * windows cross or touch it; what is left of the wall on either side stays as walls of their own. Doors and
     * windows are always erased whole.
     */
    public List<BoardEvent> eraseWallPiece(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                           EraseWallPieceCommand cmd) {
        gmMap(actor, sessionId, mapId);
        Wall wall = findWall(mapId, new WallIdCommand(cmd.wallId()));
        if (wall.getKind() != WallKind.WALL) {
            throw Errors.badRequest("Only plain walls can be erased in pieces");
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        Segment segment = wall.segment();
        List<Segment> others = walls.findByMapIdOrderByCreatedAt(mapId).stream()
                .filter(w -> !w.getId().equals(wall.getId()))
                .map(Wall::segment)
                .toList();
        double[] piece = WallPieces.pieceAt(segment, others, cmd.x(), cmd.y());
        List<BoardEvent> events = new ArrayList<>();
        UndoStash.Deleted undoable = undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId());
        walls.delete(wall);
        if (undoable != null) {
            undoable.walls.add(wall);
        }
        events.add(BoardEvent.wallRemoved(mapId, wall.getId()));
        for (double[] kept : List.of(new double[]{0, piece[0]}, new double[]{piece[1], 1})) {
            double[] start = WallPieces.pointAt(segment, kept[0]);
            double[] end = WallPieces.pointAt(segment, kept[1]);
            if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 1) {
                continue;
            }
            Wall rest = new Wall(sessionId, mapId, round(start[0]), round(start[1]), round(end[0]), round(end[1]),
                    WallKind.WALL);
            rest.setColor(wall.getColor());
            Wall saved = walls.save(rest);
            if (undoable != null) {
                undoable.addedWalls.add(saved.getId());
            }
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(saved)));
        }
        fog.autoRecalculate(mapId);
        return events;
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
        if (!Double.isFinite(cmd.width()) || cmd.width() < 0.5 || cmd.width() > MAX_STROKE_WIDTH) {
            throw Errors.badRequest("Stroke width must be from 0.5 to " + (int) MAX_STROKE_WIDTH);
        }
        List<Double> points = cmd.points();
        if (points == null || points.size() < 2 || points.size() % 2 != 0 || points.size() > MAX_STROKE_VALUES
                || points.stream().anyMatch(Objects::isNull)) {
            throw Errors.badRequest("Invalid stroke points");
        }
        points.forEach(BoardService::requireCoordinate);
        if (strokes.countByMapId(mapId) >= MAX_STROKES_PER_MAP) {
            throw Errors.badRequest("Too many strokes; clear the drawing first");
        }
        boolean playerDrawn = !actor.isGm() || cmd.drawnAsPlayer();
        if (playerDrawn && strokes.countByMapIdAndPlayerDrawnTrue(mapId) >= MAX_PLAYER_STROKES_PER_MAP) {
            throw Errors.badRequest("Too many player drawings; clear them first");
        }
        String serialized = points.stream().map(d -> Double.toString(round(d))).collect(Collectors.joining(","));
        Stroke draft = new Stroke(sessionId, mapId, cmd.color(), cmd.width(), serialized, playerDrawn);
        if (cmd.id() != null) {
            if (strokes.existsById(cmd.id())) {
                throw Errors.badRequest("A drawing with that id exists");
            }
            draft.setId(cmd.id());
        }
        draft.setAuthorParticipantId(actor.participantId());
        Stroke stroke = strokes.save(draft);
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
        Stroke stroke = strokes.findById(cmd.strokeId()).filter(s -> s.getMapId().equals(mapId))
                .orElseThrow(() -> Errors.notFound("Stroke not found"));
        if (!actor.isGm() && !stroke.isPlayerDrawn()) {
            throw Errors.forbidden("Players can only erase drawings made by players");
        }
        strokes.delete(stroke);
        keep(cmd.undoId(), actor, sessionId, mapId, kept -> kept.strokes.add(stroke));
        return BoardEvent.strokeErased(mapId, cmd.strokeId());
    }

    /** GM only: removes every drawing, the GM's and the players'. */
    public BoardEvent clearStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return clearStrokes(actor, sessionId, mapId, null);
    }

    /** As {@link #clearStrokes(ParticipantPrincipal, UUID, UUID)}, keeping the drawings under {@code undoId}. */
    public BoardEvent clearStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        gmMap(actor, sessionId, mapId);
        List<Stroke> all = strokes.findByMapIdOrderByCreatedAt(mapId);
        strokes.deleteAll(all);
        keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(all));
        return BoardEvent.strokesCleared(mapId);
    }

    /** The GM, and players when they may draw: removes all drawings made by players, and nothing else. */
    public BoardEvent clearPlayerStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return clearPlayerStrokes(actor, sessionId, mapId, null);
    }

    /** As {@link #clearPlayerStrokes(ParticipantPrincipal, UUID, UUID)}, keeping the drawings under {@code undoId}. */
    public BoardEvent clearPlayerStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        requireMayDraw(actor, sessionId, mapId);
        List<Stroke> players = strokes.findByMapIdOrderByCreatedAt(mapId).stream()
                .filter(Stroke::isPlayerDrawn)
                .toList();
        strokes.deleteAll(players);
        keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(players));
        return BoardEvent.playerStrokesCleared(mapId);
    }

    /** Anybody who may draw: removes the drawings they made themselves on the map, one erase event each. */
    public List<BoardEvent> clearMyStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        return clearMyStrokes(actor, sessionId, mapId, null);
    }

    /** As {@link #clearMyStrokes(ParticipantPrincipal, UUID, UUID)}, keeping the drawings under {@code undoId}. */
    public List<BoardEvent> clearMyStrokes(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UUID undoId) {
        requireMayDraw(actor, sessionId, mapId);
        List<Stroke> mine = strokes.findByMapIdAndAuthorParticipantId(mapId, actor.participantId());
        strokes.deleteAll(mine);
        keep(undoId, actor, sessionId, mapId, kept -> kept.strokes.addAll(mine));
        return mine.stream().map(s -> BoardEvent.strokeErased(mapId, s.getId())).toList();
    }

    // ---- undo ----

    /** Keeps what a deletion with {@code undoId} deleted, for its deleter to put back; nothing without an undo id. */
    private void keep(UUID undoId, ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                      Consumer<UndoStash.Deleted> add) {
        UndoStash.Deleted kept = undo.entry(undoId, sessionId, mapId, actor.participantId());
        if (kept != null) {
            add.accept(kept);
        }
    }

    /** A new wall with the id the client made for it, so it can remove it again to undo building it. */
    private Wall withId(Wall wall, UUID id) {
        if (id != null) {
            if (walls.existsById(id)) {
                throw Errors.badRequest("A wall with that id exists");
            }
            wall.setId(id);
        }
        return wall;
    }

    /**
     * Puts back what the actor deleted with an undo id (see {@link UndoStash}), as it was and with its own ids: PCs
     * and NPCs with the sheets that went with them, objects, notes, drawings and walls (removing again what was left
     * of a wall erased in part). Refused once it is no longer kept, when its map is gone, when the actor may no
     * longer make such changes, or when putting it back would pass a limit that adding it would (tokens, per player
     * too, objects, notes, walls, drawings); the events are those of adding each thing again. What is refused stays
     * kept, to be put back once there is room.
     */
    public List<BoardEvent> restore(ParticipantPrincipal actor, UUID sessionId, RestoreCommand cmd) {
        UndoStash.Deleted kept = undo.peek(cmd.undoId(), sessionId, actor.participantId());
        UUID mapId = kept.mapId();
        mapFor(actor, sessionId, mapId);
        if (!kept.objects.isEmpty() || !kept.notes.isEmpty() || !kept.walls.isEmpty()) {
            gmMap(actor, sessionId, mapId);
        }
        if (!kept.strokes.isEmpty()) {
            requireMayDraw(actor, sessionId, mapId);
        }
        // What is still gone: the rest was put back some other way, or is there again
        List<Token> backTokens = kept.tokens.stream().filter(t -> !tokens.existsById(t.getId())).toList();
        List<MapObject> backObjects = kept.objects.stream().filter(o -> !objects.existsById(o.getId())).toList();
        List<Note> backNotes = kept.notes.stream().filter(n -> !notes.existsById(n.getId())).toList();
        List<Wall> backWalls = kept.walls.stream().filter(w -> !walls.existsById(w.getId())).toList();
        List<Stroke> backStrokes = kept.strokes.stream().filter(st -> !strokes.existsById(st.getId())).toList();
        long removedWalls = kept.addedWalls.stream().filter(id -> walls.findByIdAndMapId(id, mapId).isPresent()).count();
        requireRoomFor(actor, sessionId, mapId, backTokens, backObjects.size(), backNotes.size(),
                backWalls.size() - removedWalls, backStrokes);
        undo.remove(cmd.undoId(), kept);

        List<BoardEvent> events = new ArrayList<>();
        kept.sheets.forEach(sheets::restore);
        for (Token token : backTokens) {
            entityManager.persist(token);
            events.add(BoardEvent.tokenAdded(mapId, TokenDto.from(token)));
        }
        for (MapObject object : backObjects) {
            entityManager.persist(object);
            events.add(BoardEvent.objectAdded(mapId, MapObjectDto.from(object)));
        }
        for (Note note : backNotes) {
            entityManager.persist(note);
            events.add(BoardEvent.noteAdded(mapId, NoteDto.from(note)));
        }
        for (UUID added : kept.addedWalls) {
            walls.findByIdAndMapId(added, mapId).ifPresent(wall -> {
                walls.delete(wall);
                events.add(BoardEvent.wallRemoved(mapId, wall.getId()));
            });
        }
        for (Wall wall : backWalls) {
            entityManager.persist(wall);
            events.add(BoardEvent.wallAdded(mapId, WallDto.from(wall)));
        }
        for (Stroke stroke : backStrokes) {
            entityManager.persist(stroke);
            events.add(BoardEvent.strokeAdded(mapId, StrokeDto.from(stroke)));
        }
        boolean vision = kept.tokens.stream().anyMatch(t -> t.getType() == TokenType.PC)
                || !kept.walls.isEmpty() || !kept.addedWalls.isEmpty()
                || kept.objects.stream().anyMatch(MapObject::affectsVision);
        if (vision) {
            entityManager.flush();
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /**
     * Refuses putting things back that adding them would be refused for: a player putting back tokens while players may
     * not add tokens, or past their own limit; and any limit of the map.
     */
    private void requireRoomFor(ParticipantPrincipal actor, UUID sessionId, UUID mapId, List<Token> backTokens,
                                long backObjects, long backNotes, long moreWalls, List<Stroke> backStrokes) {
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
            if (strokes.countByMapId(mapId) + backStrokes.size() > MAX_STROKES_PER_MAP) {
                throw Errors.badRequest("Too many strokes; clear the drawing first");
            }
            long playerDrawn = backStrokes.stream().filter(Stroke::isPlayerDrawn).count();
            if (playerDrawn > 0
                    && strokes.countByMapIdAndPlayerDrawnTrue(mapId) + playerDrawn > MAX_PLAYER_STROKES_PER_MAP) {
                throw Errors.badRequest("Too many player drawings; clear them first");
            }
        }
    }

    // ---- pings ----

    /**
     * Anyone points at a spot on a map they can see. Only the GM can also pull everybody's view there; a player
     * asking for it just pings.
     */
    @Transactional(readOnly = true)
    public BoardEvent ping(ParticipantPrincipal actor, UUID sessionId, UUID mapId, PingCommand cmd) {
        mapFor(actor, sessionId, mapId);
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        return BoardEvent.ping(mapId, new PingDto(actor.participantId(), round(cmd.x()), round(cmd.y()),
                actor.isGm() && cmd.pulls()));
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
        return sessions.findById(sessionId).map(s -> s.getRules().playersMoveAnyPc()).orElse(false);
    }

    private void requireMayDraw(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        mapFor(actor, sessionId, mapId);
        if (!actor.isGm() && !sessions.findById(sessionId).map(s -> s.getRules().playersDraw()).orElse(false)) {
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

    static void requireCoordinate(double value) {
        if (!Double.isFinite(value) || Math.abs(value) > MAX_COORDINATE) {
            throw Errors.badRequest("Coordinate out of range");
        }
    }

    /** Trims a description and caps it at 2000 characters (the database column limit). */
    static String description(String value) {
        if (value == null) {
            return "";
        }
        String trimmed = value.strip();
        return trimmed.length() > 2000 ? trimmed.substring(0, 2000) : trimmed;
    }

    /** A color as {@code #rrggbb}, or {@code #rrggbbaa} with an alpha byte for a see-through color. */
    static void requireColor(String color) {
        if (color == null || !COLOR.matcher(color).matches()) {
            throw Errors.badRequest("Color must be a hex value like #aabbcc or #aabbcc80");
        }
    }

    /** Walls are always drawn solid: their color is {@code #rrggbb}, without an alpha byte. */
    static void requireWallColor(String color) {
        if (color == null || !WALL_COLOR.matcher(color).matches()) {
            throw Errors.badRequest("Wall color must be a hex value like #aabbcc");
        }
    }

    static double round(double value) {
        return Math.round(value * 100.0) / 100.0;
    }
}
