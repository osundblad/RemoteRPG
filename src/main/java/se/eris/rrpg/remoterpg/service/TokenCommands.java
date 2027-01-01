package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.ElevationRange;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenSize;
import se.eris.rrpg.remoterpg.domain.BoardPoint;
import se.eris.rrpg.remoterpg.domain.GridPlacement;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
import se.eris.rrpg.remoterpg.domain.WallStop;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.domain.TokenWeapon;
import se.eris.rrpg.remoterpg.domain.TokenWound;
import se.eris.rrpg.remoterpg.dto.AssignOwnerCommand;
import se.eris.rrpg.remoterpg.dto.AddTokenCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CopyTokensCommand;
import se.eris.rrpg.remoterpg.dto.SpotDto;
import se.eris.rrpg.remoterpg.dto.MoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RemoveTokenCommand;
import se.eris.rrpg.remoterpg.dto.RevealTokenCommand;
import se.eris.rrpg.remoterpg.dto.MapDto;
import se.eris.rrpg.remoterpg.dto.MapElevationLimitsCommand;
import se.eris.rrpg.remoterpg.dto.MapGridCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenElevationCommand;
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.domain.BoardGrid.SQUARE;
import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Tokens on a map: adding and copying them, moving, editing, owning, revealing and removing them, and what
 * they see. Wherever a token is put, it lands where its map's {@link TokenSnap} lets it; a drag under way is
 * relayed where the pointer is, as the steps that follow it are ({@link DragSnapshots}), and only its drop snaps.
 */
@Service
@Transactional
public class TokenCommands {

    private final BoardAccess access;
    private final TokenRepository tokens;
    private final GameSessionRepository sessions;
    private final FogService fog;
    private final CharacterSheets sheets;
    /** The drags under way, whose steps are relayed without reading the database. */
    private final DragSnapshots drags;
    /** What was deleted lately, for its deleter to put back. */
    private final UndoStash undo;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;
    private final MapRoom room;
    /** The fights on the maps, which the tokens deleted leave. */
    private final CombatTracker combats;
    /** The in-game time, which the lights tokens carry burn down in. */
    private final TimeKeeper time;
    /** The walls, which stop the players' tokens on the maps that say so. */
    private final WallCache walls;
    /** Where the tokens standing on walls came from, the side the walls let them leave to. */
    private final TokenApproaches approaches;
    /** How often a player's token may be stopped by walls. */
    private final WallStopPace pace;
    /** What is taken now, on top of the most the code takes. */
    private final Limits limits;
    private final PlayState state;
    /** Whose the PCs in the parties of the travel maps are. */
    private final PartyPlayers partyPlayers;
    /** Which pictures a player may give their token. */
    private final ImageReferences references;

    public TokenCommands(BoardAccess access, TokenRepository tokens, GameSessionRepository sessions, FogService fog,
                         CharacterSheets sheets, UndoStash undo, DragSnapshots drags, TokenCache tokenCache,
                         MapRoom room, CombatTracker combats, TimeKeeper time, WallCache walls,
                         TokenApproaches approaches, WallStopPace pace, Limits limits,
                         PlayState state, PartyPlayers partyPlayers, ImageReferences references) {
        this.references = references;
        this.state = state;
        this.partyPlayers = partyPlayers;
        this.limits = limits;
        this.walls = walls;
        this.approaches = approaches;
        this.pace = pace;
        this.combats = combats;
        this.time = time;
        this.tokenCache = tokenCache;
        this.room = room;
        this.drags = drags;
        this.access = access;
        this.tokens = tokens;
        this.sessions = sessions;

        this.fog = fog;
        this.sheets = sheets;
        this.undo = undo;
    }

    /**
     * The GM can add any token. When the GM allows it, a player can add PC tokens for themselves: the type, owner,
     * and picture are then decided by the server, not by the command. A sheet in the command becomes the new
     * character's sheet, at full HP. Without a size it is 1 square across.
     */
    public BoardEvent addToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddTokenCommand cmd) {
        GameMap map = access.mapFor(actor, sessionId, mapId);
        TokenType type;
        UUID owner;
        UUID imageId;
        if (actor.isGm()) {
            if (cmd.type() == null) {
                throw Errors.badRequest("Token type is required");
            }
            type = cmd.type();
            owner = type == TokenType.PC ? access.requireOwner(sessionId, cmd.ownerParticipantId()) : null;
            imageId = cmd.imageId();
            // On a connection of its own: the sheet's derived values may wait for their tables to be read
            state.aside(() -> access.requireImageOrNone(sessionId, cmd.imageId()));
        } else {
            access.requireNotFrozen(actor, sessionId);
            access.requirePlayersAddTokens(sessionId);
            room.requirePlayerTokenRoom(mapId, actor.participantId(), 1);
            type = TokenType.PC;
            owner = actor.participantId();
            imageId = null;
        }
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        double size = tokenSize(cmd.size(), TokenSize.DEFAULT);
        room.askedBy(actor).requireTokenRoom(mapId, 1);
        Token token = created(actor, map, cmd, type, owner, imageId, landing(snapOf(map), map, cmd.x(), cmd.y(), size));
        if (type == TokenType.PC) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.tokenAdded(mapId, tokenCache.dto(token));
    }

    /**
     * The GM's new PC or NPC on a travel map, where it stands nowhere (see {@link PartyPeople}); the caller has checked
     * that the map has room for it.
     */
    Token create(ParticipantPrincipal actor, GameMap map, AddTokenCommand cmd) {
        UUID sessionId = map.getSessionId();
        UUID owner = cmd.type() == TokenType.PC ? access.requireOwner(sessionId, cmd.ownerParticipantId()) : null;
        state.aside(() -> access.requireImageOrNone(sessionId, cmd.imageId()));
        return created(actor, map, cmd, cmd.type(), owner, cmd.imageId(), NOWHERE);
    }

    /** Where the tokens of a travel map are, which shows none of them. */
    private static final BoardPoint NOWHERE = new BoardPoint(0, 0);

    private Token created(ParticipantPrincipal actor, GameMap map, AddTokenCommand cmd, TokenType type,
                          @Nullable UUID owner, @Nullable UUID imageId, BoardPoint at) {
        String label = tokenLabel(cmd.label());
        limits.requireLength(Limit.TOKEN_NAME_LENGTH, "Token label", label, null);
        requireColor(cmd.color());
        Token token = new Token(map.getSessionId(), map.getId(), type, label, at.x(), at.y(), cmd.color(), owner,
                imageId);
        token.setSize(tokenSize(cmd.size(), TokenSize.DEFAULT));
        token.setDescription(sheets.create(actor, map.getSessionId(), token.getCharacterId(), cmd.sheet(),
                cmd.description()));
        token.getWeapons().addAll(sheets.weapons(token.getCharacterId()));
        return tokens.save(token);
    }

    /** Distance in board pixels between copies placed in one go, so they do not land on top of each other. */
    static final double COPY_SPREAD = 80;

    /**
     * Where the {@code i}th of {@code count} copies goes when they are spread from (x, y), {@code step} apart: side by
     * side to the right, in rows as wide as fit before the edge of where anything can be placed, the rows going down,
     * or up when they would pass the bottom edge.
     */
    static @NonNull SpotDto spread(double x, double y, int i, int count, double step) {
        int perRow = (int) Math.max(1, Math.floor((MAX_COORDINATE - x) / step) + 1);
        int rows = (count + perRow - 1) / perRow;
        double down = y + (rows - 1) * step <= MAX_COORDINATE ? step : -step;
        return new SpotDto(x + (i % perRow) * step, y + (double) (i / perRow) * down);
    }

    /** How far apart copies of these tokens are spread: {@link #COPY_SPREAD} for 1 square, more for bigger ones. */
    static double spreadStep(List<Token> copied) {
        int across = copied.stream().mapToInt(t -> TokenSize.across(t.getSize())).max().orElse(1);
        return COPY_SPREAD + (across - 1) * SQUARE;
    }

    /**
     * GM only: copies tokens from the campaign's other maps onto this one, keeping their look, owner and picture. A copy
     * belongs to the same character as its source, so it shares its sheet and description; a character already on this
     * map is not copied again. Copied NPCs start hidden from the players, like new ones. Each goes to its place in
     * {@code positions} when given, else they go side by side from {@code (x, y)}.
     */
    public List<BoardEvent> copyTokens(ParticipantPrincipal actor, UUID sessionId, UUID mapId, CopyTokensCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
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
        List<TokenDto> here = tokenCache.onMap(sessionId, mapId);
        Set<UUID> present = here.stream().map(TokenDto::characterId).collect(Collectors.toCollection(HashSet::new));
        List<Token> sources = tokens.findAllById(ids).stream()
                .filter(t -> t.getSessionId().equals(sessionId) && !t.getMapId().equals(mapId))
                .sorted(Comparator.comparingInt(t -> ids.indexOf(t.getId())))
                .filter(t -> present.add(t.getCharacterId()))
                .toList();
        room.requireTokenRoom(mapId, sources.size());
        room.requireLightRoom(mapId, lightsPastTheParty(here, sources), 0);
        TokenSnap snap = snapOf(map);
        double step = spreadStep(sources);
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < sources.size(); i++) {
            Token source = sources.get(i);
            SpotDto spot = positions == null ? spread(cmd.x(), cmd.y(), i, sources.size(), step)
                    : positions.get(ids.indexOf(source.getId()));
            double size = source.getSize();
            BoardPoint at = landing(snap, map, spot.x(), spot.y(), size);
            events.add(BoardEvent.tokenAdded(mapId,
                    tokenCache.dto(tokens.save(copyOf(source, mapId, at.x(), at.y())))));
        }
        if (sources.stream().anyMatch(Token::affectsVision)) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /** Another token of the same character, for another map, not saved yet; an NPC's is hidden from the players. */
    static @NonNull Token copyOf(Token source, UUID mapId, double x, double y) {
        Token copy = new Token(source.getSessionId(), mapId, source.getType(), source.getLabel(), x, y,
                source.getColor(), source.getOwnerParticipantId(), source.getImageId());
        copy.setSize(source.getSize());
        copy.setCharacterId(source.getCharacterId());
        copy.setDescription(source.getDescription());
        copy.setRotation(source.getRotation());
        copy.setDarkSight(source.getDarkSight());
        copy.setLight(source.getLight());
        source.getWounds().forEach(w -> copy.getWounds().add(
                new TokenWound(w.getName(), w.getCurrentHp(), w.getMaxHp())));
        source.getWeapons().forEach(w -> copy.getWeapons().add(
                new TokenWeapon(w.getName(), w.getStats())));
        return copy;
    }

    /** How many of the tokens to copy bring a light that the map's limits count: all but a party's own. */
    private static int lightsPastTheParty(List<TokenDto> here, List<Token> copied) {
        long lit = copied.stream().filter(t -> t.getLight() != null).count();
        long litPcs = copied.stream().filter(t -> t.getLight() != null && t.getType() == TokenType.PC).count();
        long present = here.stream().filter(t -> t.light() != null && t.type() == TokenType.PC).count();
        return (int) lit - MapRoom.partyLights(present, litPcs);
    }

    public BoardEvent moveToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveTokenCommand cmd) {
        GameMap map = access.mapFor(actor, sessionId, mapId);
        requireCoordinate(cmd.x());
        requireCoordinate(cmd.y());
        requireRotation(cmd.rotation());
        List<BoardPoint> waypoints = waypoints(cmd.waypoints());
        Token token = token(mapId, cmd.tokenId());
        access.requireNotFrozen(actor, sessionId);
        if (!actor.isGm() && !access.mayPlace(actor, sessionId, token)) {
            throw Errors.forbidden("You can only move your own PC token");
        }
        double rotation = cmd.rotation() == null ? token.getRotation() : rotation(cmd.rotation());
        // Only where it lands is snapped: a position under way is relayed as it is, so the drag glides for everybody.
        TokenSnap snap = cmd.done() ? snapOf(map) : TokenSnap.FREE;
        BoardPoint at = landing(snap, map, cmd.x(), cmd.y(), token.getSize());
        BoardPoint from = new BoardPoint(token.getX(), token.getY());
        // Where the token goes by, from where it is to where it lands.
        List<BoardPoint> way = List.of(at);
        if (cmd.done() && wallsStop(actor, map, cmd)) {
            way = wayStoppedByWalls(actor, map, snap, token, token.getSize(), waypoints, at);
            at = way.getLast();
        } else if (cmd.done()) {
            way = wayPastWalls(map, snap, token, waypoints, at);
        }
        double x = at.x();
        double y = at.y();
        boolean knew = cmd.done() && fog.playersKnow(map, token);
        if (cmd.done()) {
            boolean moved = token.getX() != x || token.getY() != y;
            token.setX(x);
            token.setY(y);
            token.setRotation(rotation);
            tokens.save(token);
            if (moved) {
                approaches.moved(token.getId(), mapId, from, at, walls.lines(sessionId, mapId));
            }
            // Vision is all round, so only moving a PC (or a light) changes what the players see, not turning it.
            if (moved && token.affectsVision()) {
                if (!Boolean.TRUE.equals(cmd.placed())) {
                    fog.exploreAlong(map, actor.participantId(), token, way);
                }
                fog.autoRecalculate(mapId);
            }
        }
        // In-flight drag updates are only relayed; mutating the managed entity would flush them to the database.
        TokenDto checked = tokenCache.dto(token);
        if (cmd.done()) {
            drags.forget(actor, token.getId());
        } else {
            // The rest of the drag is relayed from this, without the database (see DragSnapshots).
            drags.remember(actor, sessionId, mapId, token.getId(), checked);
        }
        TokenDto placed = checked.placed(x, y, rotation);
        // Only a player's way is shown to the others: the GM's may go through what the players have not seen.
        return cmd.done() ? BoardEvent.tokenPutDown(mapId, placed, knew)
                : BoardEvent.tokenMoved(mapId, placed, false, actor.isGm() ? null : waypoints);
    }

    /** Whether walls stop the move: a player's as the map says, whatever they ask for; a GM's when they ask for it. */
    private static boolean wallsStop(ParticipantPrincipal actor, GameMap map, MoveTokenCommand cmd) {
        return actor.isGm() ? Boolean.TRUE.equals(cmd.wallsStop()) : map.isWallsStopTokens();
    }

    /**
     * The spots the actor's token, {@code size} squares across, goes by when it is dragged by {@code waypoints} to
     * {@code to} and stops at the walls in its way: from where it is to where it stops, each leg straight (see
     * {@link WallStop#wayAlong}). Every wall counts, also those the players have not seen, so no wall is passed in the
     * dark. Each waypoint lands as the token would. A token on a wall leaves it only to the side it came from
     * ({@link TokenApproaches}). Refused (429) when the actor has had too many stopped lately ({@link WallStopPace}),
     * unless the token goes nowhere.
     */
    private @NonNull List<BoardPoint> wayStoppedByWalls(ParticipantPrincipal actor, GameMap map, TokenSnap snap,
                                                        Token token, double size, List<BoardPoint> waypoints,
                                                        BoardPoint to) {
        BoardPoint from = new BoardPoint(token.getX(), token.getY());
        if (waypoints.isEmpty() && to.equals(from)) {
            return List.of(from, to); // only turned, or put back where it is: nothing to stop
        }
        pace.require(actor.participantId());
        return WallStop.wayAlong(map.getGridShape(), snap, size, from, path(map, snap, size, waypoints, to),
                walls.stopping(map.getSessionId(), map.getId()),
                p -> new BoardPoint(onBoard(p.x()), onBoard(p.y())), approaches.cameFrom(token.getId(), from));
    }

    /**
     * The spots a token no wall stops goes by, from where it is to {@code to}, for what is explored on the way: only
     * {@code to} when the way goes through a wall, for then it was lifted over.
     */
    private @NonNull List<BoardPoint> wayPastWalls(GameMap map, TokenSnap snap, Token token,
                                                   List<BoardPoint> waypoints, BoardPoint to) {
        if (!fog.exploresAlong(map, token)) {
            return List.of(to); // nobody asks for the way
        }
        BoardPoint from = new BoardPoint(token.getX(), token.getY());
        List<BoardPoint> way = new ArrayList<>();
        way.add(from);
        way.addAll(path(map, snap, token.getSize(), waypoints, to));
        return WallStop.isClear(way, walls.stopping(map.getSessionId(), map.getId()),
                approaches.cameFrom(token.getId(), from)) ? way : List.of(to);
    }

    /** The spots a drag by {@code waypoints} to {@code to} goes by, each waypoint where the token would land there. */
    private static @NonNull List<BoardPoint> path(GameMap map, TokenSnap snap, double size,
                                                  List<BoardPoint> waypoints, BoardPoint to) {
        List<BoardPoint> path = new ArrayList<>();
        waypoints.forEach(w -> path.add(landing(snap, map, w.x(), w.y(), size)));
        path.add(to);
        return path;
    }

    /**
     * Where a token of {@code size} put down at {@code (x, y)} lands under {@code snap} on the map's grid, kept within
     * where anything may be placed: a square or hex at the very edge has its middle or corner a little beyond it, and a
     * campaign's download refuses anything past the edge.
     */
    private static @NonNull BoardPoint landing(TokenSnap snap, GameMap map, double x, double y, double size) {
        BoardPoint at = snap.snap(map.getGridShape(), x, y, size);
        return new BoardPoint(onBoard(at.x()), onBoard(at.y()));
    }

    /**
     * Where tokens may be put down on the map: its own placement, else the campaign's (from before each map had its
     * own); anywhere when neither is set.
     */
    private TokenSnap snapOf(GameMap map) {
        if (map.getTokenSnap() != null) {
            return map.getTokenSnap();
        }
        return sessions.findById(map.getSessionId()).map(s -> s.getRules().tokenSnap()).orElse(TokenSnap.FREE);
    }

    /**
     * The GM gives a PC to a player, or to nobody (the GM). A player controls a character, not one token of it: every
     * token of the PC, on every map, goes to them, so the sheet (the character's) is theirs alone, and no copy on
     * another map keeps it for the one who had it. The events are the token's own first, then those of the copies
     * that changed.
     */
    public List<BoardEvent> assignOwner(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                        AssignOwnerCommand cmd) {
        access.gmAnyMap(actor, sessionId, mapId);
        Token token = token(mapId, cmd.tokenId());
        if (token.getType() != TokenType.PC) {
            throw Errors.badRequest("Only PC tokens can be controlled by a player");
        }
        UUID owner = access.requireOwner(sessionId, cmd.ownerParticipantId());
        Runnable partyNews = partyPlayers.news(sessionId);
        token.setOwnerParticipantId(owner);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token))));
        for (Token copy : tokens.findByCharacterId(sessionId, token.getCharacterId())) {
            if (!copy.getId().equals(token.getId()) && copy.getSessionId().equals(sessionId)
                    && copy.getType() == TokenType.PC && !Objects.equals(copy.getOwnerParticipantId(), owner)) {
                copy.setOwnerParticipantId(owner);
                events.add(BoardEvent.tokenUpdated(copy.getMapId(), tokenCache.dto(tokens.save(copy))));
            }
        }
        partyNews.run();
        return events;
    }

    /**
     * Renames a token and sets its color, picture and size. The GM may edit any token; a player only a token they own.
     * The description is its character's, set with the sheet. A new size keeps the top left of its footprint where it
     * was on squares, and its center on hexes (see {@link TokenSize#resized}), put down as the map places tokens; on a
     * travel map it stands nowhere.
     */
    public BoardEvent updateToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UpdateTokenCommand cmd) {
        GameMap map = access.anyMapFor(actor, sessionId, mapId);
        Token token = token(mapId, cmd.tokenId());
        if (!actor.isGm() && !BoardAccess.controls(actor, token)) {
            throw Errors.forbidden("You can only edit your own token");
        }
        String label = tokenLabel(cmd.label());
        limits.requireLength(Limit.TOKEN_NAME_LENGTH, "Token label", label, token.getLabel());
        requireColor(cmd.color());
        access.requireImageOrNone(sessionId, cmd.imageId());
        if (!actor.isGm() && cmd.imageId() != null && !cmd.imageId().equals(token.getImageId())
                && !references.isForTokens(sessionId, cmd.imageId())) {
            throw Errors.badRequest(BoardAccess.UNKNOWN_IMAGE); // as one there is none of
        }
        double size = tokenSize(cmd.size(), token.getSize());
        boolean knew = fog.playersKnow(map, token);
        token.setLabel(label);
        token.setColor(cmd.color());
        token.setImageId(cmd.imageId());
        boolean resized = size != token.getSize();
        if (resized) {
            // A new size moves its footprint and where its vision starts, which the players may not while frozen.
            access.requireNotFrozen(actor, sessionId);
        }
        if (resized && map.isTravel()) {
            token.setSize(size);
        } else if (resized) {
            BoardPoint grown = TokenSize.resized(map.getGridShape(), token.getX(), token.getY(), token.getSize(), size);
            TokenSnap snap = snapOf(map);
            BoardPoint at = landing(snap, map, grown.x(), grown.y(), size);
            // A new size moves its center too: a player's goes there as a drag would, stopped by the walls in its way.
            if (!actor.isGm() && map.isWallsStopTokens()) {
                at = wayStoppedByWalls(actor, map, snap, token, size, List.of(), at).getLast();
            }
            BoardPoint from = new BoardPoint(token.getX(), token.getY());
            token.setX(at.x());
            token.setY(at.y());
            token.setSize(size);
            if (!at.equals(from)) {
                approaches.moved(token.getId(), mapId, from, at, walls.lines(sessionId, mapId));
            }
        }
        BoardEvent event = BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token)), knew);
        // A PC sees, and a light shines, further from a bigger token, and it stands somewhere else.
        if (resized && token.affectsVision()) {
            fog.autoRecalculate(mapId);
        }
        return event;
    }

    /**
     * The GM may remove any token; a player only one they own, and only while players may add tokens and are not
     * frozen. Who is in the parties of a travel map is the GM's alone to say.
     */
    public BoardEvent removeToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveTokenCommand cmd) {
        GameMap map = actor.isGm() ? access.gmAnyMap(actor, sessionId, mapId) : access.mapFor(actor, sessionId, mapId);
        Token token = token(mapId, cmd.tokenId());
        if (!actor.isGm()) {
            access.requireNotFrozen(actor, sessionId);
            if (!access.playersAddTokens(sessionId) || !BoardAccess.controls(actor, token)) {
                throw Errors.forbidden("You can only remove a token you own");
            }
        }
        Runnable partyNews = partyPlayers.news(sessionId, List.of(token));
        BoardEvent event = delete(map, token, undo.entry(cmd.undoId(), sessionId, mapId, actor.participantId()));
        partyNews.run();
        if (token.affectsVision()) {
            fog.autoRecalculate(mapId);
        }
        return event;
    }

    /** Deletes the token, with its character's sheet when it is its last, both kept in {@code kept} (null: not). */
    BoardEvent delete(GameMap map, Token token, UndoStash.@Nullable Deleted kept) {
        BoardEvent removed = deleteButSheet(map, token, kept);
        sheets.deleteOrphans(map.getSessionId());
        return removed;
    }

    /** As {@link #delete}, of several. */
    @NonNull List<BoardEvent> deleteAll(GameMap map, List<Token> gone, UndoStash.@Nullable Deleted kept) {
        List<BoardEvent> events = gone.stream().map(token -> deleteButSheet(map, token, kept)).toList();
        if (!gone.isEmpty()) {
            sheets.deleteOrphans(map.getSessionId()); // once, as it goes through all of the campaign's tokens
        }
        return events;
    }

    private BoardEvent deleteButSheet(GameMap map, Token token, UndoStash.@Nullable Deleted kept) {
        if (kept != null) {
            sheets.orphanedWithout(token).ifPresent(kept.sheets::add);
        }
        boolean knew = fog.playersKnow(map, token);
        tokens.delete(token);
        approaches.forget(token.getId());
        combats.tokenRemoved(map, token.getId(), knew);
        if (kept != null) {
            // Detached by now: plain lists keep what it was in, had and was hurt in, for putting it back.
            token.setStates(new ArrayList<>(token.getStates()));
            token.setWounds(new ArrayList<>(token.getWounds()));
            token.setWeapons(new ArrayList<>(token.getWeapons()));
            kept.tokens.add(token);
        }
        return BoardEvent.tokenRemoved(map.getId(), token.getId(), knew);
    }

    /**
     * GM only: reveals an NPC to the players, or hides it from them again. PCs are always known to the players, and who is
     * in a party of NPCs never is.
     */
    public BoardEvent setTokenRevealed(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RevealTokenCommand cmd) {
        GameMap map = access.gmAnyMap(actor, sessionId, mapId);
        Token token = token(mapId, cmd.tokenId());
        if (token.getType() != TokenType.NPC) {
            throw Errors.badRequest("Only NPC tokens can be hidden from the players");
        }
        if (cmd.revealed() && partyPlayers.isAmongNpcs(map, token)) {
            throw Errors.badRequest("The players are never told who is in a party of NPCs");
        }
        Runnable partyNews = partyPlayers.news(sessionId, List.of(token));
        boolean knew = fog.playersKnow(map, token);
        token.setRevealed(cmd.revealed());
        combats.tokenRevealed(map, token.getId());
        Token saved = tokens.save(token);
        partyNews.run();
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(saved), knew);
    }

    public BoardEvent setVision(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetVisionCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        int visionRadius = visionRadius(cmd.visionRadius());
        Token token = token(mapId, cmd.tokenId());
        token.setVisionRadius(visionRadius);
        if (cmd.darkSight() != null) {
            token.setDarkSight(BoardValidation.darkSight(cmd.darkSight()));
        }
        Token saved = tokens.save(token);
        fog.autoRecalculate(mapId);
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(saved));
    }

    /**
     * The light a token carries: for the GM, and for a player who may move it. How long it burns for is the GM's; it
     * burns down in in-game time from when it is lit (see {@link TimeKeeper#burning}), and a burning one is the same on
     * the character's tokens on other maps, so it follows them there.
     */
    public List<BoardEvent> setLight(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                     SetTokenLightCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
        Token token = token(mapId, cmd.tokenId());
        access.requireNotFrozen(actor, sessionId);
        if (!actor.isGm() && !access.mayPlace(actor, sessionId, token)) {
            throw Errors.forbidden("You may not light this token");
        }
        Light before = token.getLight();
        Light light = BoardValidation.light(cmd.light());
        room.askedBy(actor).requireLightRoom(mapId, before == null && light != null ? 1 : 0, 0);
        token.setLight(TimeKeeper.burning(before, light, actor.isGm(), now(sessionId)));
        return lightChanged(sessionId, token, before);
    }

    /**
     * How high a token is above the ground: for the GM, at any height, and for a player who may move it, within the
     * map's {@link ElevationRange} (or toward it, from where the GM put it outside): a height beyond it is brought
     * within it rather than refused, as the limits may have changed while the player's step was on its way. Neither
     * vision nor light changes with it, so the fog stays as it is.
     */
    public BoardEvent setElevation(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                   SetTokenElevationCommand cmd) {
        GameMap map = access.mapFor(actor, sessionId, mapId);
        Token token = token(mapId, cmd.tokenId());
        access.requireNotFrozen(actor, sessionId);
        if (!actor.isGm() && !access.mayPlace(actor, sessionId, token)) {
            throw Errors.forbidden("You may not move this token");
        }
        int elevation = BoardValidation.elevation(cmd.elevation());
        token.setElevation(actor.isGm() ? elevation : ElevationRange.of(map).toward(token.getElevation(), elevation));
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token)));
    }

    /**
     * How far above and below the ground the PCs and NPCs on a map may go, for everybody (the GM only); a limit not
     * given stays as it is. Those that were within the old limits and are outside the new ones move to the nearest
     * height within them; those the GM put outside the old ones stay where they are.
     *
     * @return the map's change, then one for each PC/NPC moved
     */
    public List<BoardEvent> setElevationLimits(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                               MapElevationLimitsCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null || (cmd.highestAbove() == null && cmd.deepestBelow() == null)) {
            throw Errors.badRequest("The limits are required");
        }
        int highest = cmd.highestAbove() == null ? map.getHighestAbove()
                : BoardValidation.elevationLimit(cmd.highestAbove(), "Highest above the ground");
        int deepest = cmd.deepestBelow() == null ? map.getDeepestBelow()
                : BoardValidation.elevationLimit(cmd.deepestBelow(), "Deepest below the ground");
        ElevationRange before = ElevationRange.of(map);
        map.setHighestAbove(highest);
        map.setDeepestBelow(deepest);
        ElevationRange after = ElevationRange.of(map);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.mapUpdated(MapDto.from(map)));
        for (Token token : tokens.findByMapIdOrderByCreatedAt(mapId)) {
            int moved = before.moved(token.getElevation(), after);
            if (moved != token.getElevation()) {
                token.setElevation(moved);
                events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token))));
            }
        }
        return events;
    }

    /**
     * GM only: makes a map's grid squares or hexes. When the shape changes and tokens may not go anywhere on the map,
     * its PCs and NPCs move into the new grid, each to the nearest place where it fits ({@link GridPlacement}); with
     * {@link MapGridCommand#restore()} (the GM's Undo of such a change), the tokens named go back exactly where they
     * were and none other moves. The tokens' changes come first and the map's last, so a client has them all when it
     * sees the new grid; with fog those of the big revealed NPCs that stay where they are too, as the squares or hexes
     * they are seen on are others in another grid.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 without a shape, or for a place out of range;
     *                                                                404 for a token to restore that is not on the map
     */
    public List<BoardEvent> setGridShape(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MapGridCommand cmd) {
        GameMap map = access.gmMap(actor, sessionId, mapId);
        if (cmd == null || cmd.gridShape() == null) {
            throw Errors.badRequest("The grid's shape is required");
        }
        // What the players saw before the change
        FogContext seen = fog.context(mapId);
        Map<UUID, BoardPoint> places = new LinkedHashMap<>();
        if (cmd.restore() != null) {
            if (cmd.restore().size() > MAX_TOKENS_PER_MAP) {
                throw Errors.badRequest("Too many tokens");
            }
            for (MapGridCommand.TokenPlace place : cmd.restore()) {
                if (place == null || place.tokenId() == null) {
                    throw Errors.badRequest("Token id is required");
                }
                requireCoordinate(place.x());
                requireCoordinate(place.y());
                token(mapId, place.tokenId());
                places.put(place.tokenId(), new BoardPoint(place.x(), place.y()));
            }
        } else if (cmd.gridShape() != map.getGridShape()) {
            // The PCs and the NPCs the players see settle first, so where they land tells nothing of the hidden ones.
            Map<Boolean, List<GridPlacement.Piece>> pieces = tokens.findByMapIdOrderByCreatedAt(mapId).stream()
                    .collect(Collectors.partitioningBy(
                            t -> seen.tokenVisible(t.getType(), t.isRevealed(), t.getX(), t.getY(), t.getSize()),
                            Collectors.mapping(t -> new GridPlacement.Piece(t.getId(), t.getX(), t.getY(), t.getSize()),
                                    Collectors.toList())));
            places.putAll(GridPlacement.settle(cmd.gridShape(), snapOf(map), pieces.get(true), pieces.get(false)));
        }
        boolean reshaped = cmd.gridShape() != map.getGridShape();
        map.setGridShape(cmd.gridShape());
        List<BoardEvent> events = new ArrayList<>();
        boolean vision = false;
        for (Map.Entry<UUID, BoardPoint> place : places.entrySet()) {
            Token token = token(mapId, place.getKey());
            // Of an NPC they could not see the players hear nothing, unless it moved into their sight.
            boolean knew = seen.tokenVisible(token.getType(), token.isRevealed(), token.getX(), token.getY(),
                    token.getSize());
            token.setX(onBoard(place.getValue().x()));
            token.setY(onBoard(place.getValue().y()));
            vision |= token.affectsVision();
            events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token)), knew));
        }
        if (reshaped && map.isFogEnabled()) {
            tokens.findByMapIdOrderByCreatedAt(mapId).stream()
                    .filter(t -> t.getType() == TokenType.NPC && t.isRevealed() && t.getSize() > 1
                            && !places.containsKey(t.getId()))
                    .forEach(t -> events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(t),
                            seen.tokenVisible(t.getType(), t.isRevealed(), t.getX(), t.getY(), t.getSize()))));
        }
        events.add(BoardEvent.mapUpdated(MapDto.from(map)));
        if (vision) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    /**
     * Lights a new light in place of a token's burnt out one (Light a new one): for the GM, and for a player who may
     * move it; on the character's other maps too.
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 when the token carries no light, 404 for a
     *                                                                token not in the campaign
     */
    public List<BoardEvent> relight(ParticipantPrincipal actor, UUID sessionId, UUID tokenId) {
        Token token = tokens.findById(tokenId).filter(t -> sessionId.equals(t.getSessionId()))
                .orElseThrow(() -> Errors.notFound("Token not found"));
        access.mapFor(actor, sessionId, token.getMapId());
        access.requireNotFrozen(actor, sessionId);
        if (!actor.isGm() && !access.mayPlace(actor, sessionId, token)) {
            throw Errors.forbidden("You may not light this token");
        }
        Light before = token.getLight();
        if (before == null) {
            throw Errors.badRequest("It carries no light");
        }
        token.setLight(before.relit(now(sessionId)));
        return lightChanged(sessionId, token, before);
    }

    /** The token's light changed: it is saved, the fog follows, and a burning light goes with it to its other maps. */
    private List<BoardEvent> lightChanged(UUID sessionId, Token token, @Nullable Light before) {
        UUID mapId = token.getMapId();
        Token saved = tokens.save(token);
        fog.autoRecalculate(mapId);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(saved)));
        Light light = saved.getLight();
        if (light != null && (light.burnsFor() != null || before != null && before.burnsFor() != null)) {
            events.addAll(time.carryOver(sessionId, saved));
        }
        return events;
    }

    /** The campaign's in-game time now, while it is kept; else null. */
    private @Nullable Long now(UUID sessionId) {
        GameTime kept = sessions.require(sessionId).getTime();
        return kept.running() ? kept.now() : null;
    }

    /** The token on the map; 400 without an id, 404 when there is none. */
    private Token token(UUID mapId, UUID tokenId) {
        return requireOnMap(tokens, tokenId, mapId, "Token");
    }
}
