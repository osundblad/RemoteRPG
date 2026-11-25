package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenSnap;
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
import se.eris.rrpg.remoterpg.dto.SetTokenLightCommand;
import se.eris.rrpg.remoterpg.dto.SetVisionCommand;
import se.eris.rrpg.remoterpg.dto.UpdateTokenCommand;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * Tokens on a map: adding and copying them, moving, editing, owning, revealing and removing them, and what
 * they see. Wherever a token is put, it lands where the campaign's {@link TokenSnap} lets it.
 */
@Service
@Transactional
public class TokenCommands {

    private final BoardAccess access;
    private final TokenRepository tokens;
    private final StoredImageRepository images;
    private final GameSessionRepository sessions;
    private final FogService fog;
    private final CharacterSheets sheets;
    /** What was deleted lately, for its deleter to put back. */
    private final DragSnapshots drags;
    private final UndoStash undo;
    /** The campaign's tokens, and their characters' descriptions. */
    private final TokenCache tokenCache;

    public TokenCommands(BoardAccess access, TokenRepository tokens, StoredImageRepository images,
                         GameSessionRepository sessions, FogService fog, CharacterSheets sheets, UndoStash undo,
                         DragSnapshots drags,
            TokenCache tokenCache) {
        this.tokenCache = tokenCache;
        this.drags = drags;
        this.access = access;
        this.tokens = tokens;
        this.images = images;
        this.sessions = sessions;
        this.fog = fog;
        this.sheets = sheets;
        this.undo = undo;
    }

    /**
     * The GM can add any token. When the GM allows it, a player can add PC tokens for themselves: the type, owner,
     * and picture are then decided by the server, not by the command. A sheet in the command becomes the new
     * character's sheet, at full HP.
     */
    public BoardEvent addToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, AddTokenCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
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
        TokenSnap snap = snapOf(sessionId);
        Token token = new Token(sessionId, mapId, type, label, snap.snap(cmd.x()), snap.snap(cmd.y()), cmd.color(),
                owner, imageId);
        token.setDescription(sheets.create(actor, sessionId, token.getCharacterId(), cmd.sheet(), cmd.description()));
        token.getWeapons().addAll(sheets.weapons(token.getCharacterId()));
        token = tokens.save(token);
        if (type == TokenType.PC) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.tokenAdded(mapId, tokenCache.dto(token));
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
        access.gmMap(actor, sessionId, mapId);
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
        if (here.size() + sources.size() > MAX_TOKENS_PER_MAP) {
            throw Errors.badRequest("Too many tokens");
        }
        TokenSnap snap = snapOf(sessionId);
        List<BoardEvent> events = new ArrayList<>();
        for (int i = 0; i < sources.size(); i++) {
            Token source = sources.get(i);
            SpotDto spot = positions == null ? spread(cmd.x(), cmd.y(), i, sources.size())
                    : positions.get(ids.indexOf(source.getId()));
            Token copy = new Token(sessionId, mapId, source.getType(), source.getLabel(), snap.snap(spot.x()),
                    snap.snap(spot.y()), source.getColor(), source.getOwnerParticipantId(), source.getImageId());
            copy.setCharacterId(source.getCharacterId());
            copy.setDescription(source.getDescription());
            copy.setRotation(source.getRotation());
            copy.setDarkSight(source.getDarkSight());
            copy.setLight(source.getLight());
            source.getWounds().forEach(w -> copy.getWounds().add(
                    new TokenWound(w.getName(), w.getCurrentHp(), w.getMaxHp())));
            source.getWeapons().forEach(w -> copy.getWeapons().add(
                    new TokenWeapon(w.getName(), w.getStats())));
            events.add(BoardEvent.tokenAdded(mapId, tokenCache.dto(tokens.save(copy))));
        }
        if (sources.stream().anyMatch(Token::affectsVision)) {
            fog.autoRecalculate(mapId);
        }
        return events;
    }

    public BoardEvent moveToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, MoveTokenCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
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
        if (!actor.isGm() && !access.mayMove(actor, sessionId, token)) {
            throw Errors.forbidden("You can only move your own PC token");
        }
        double rotation = cmd.rotation() == null ? token.getRotation() : rotation(cmd.rotation());
        TokenSnap snap = snapOf(sessionId);
        double x = snap.snap(cmd.x());
        double y = snap.snap(cmd.y());
        if (cmd.done()) {
            boolean moved = token.getX() != x || token.getY() != y;
            token.setX(x);
            token.setY(y);
            token.setRotation(rotation);
            tokens.save(token);
            // Vision is all round, so only moving a PC (or a light) changes what the players see, not turning it.
            if (moved && token.affectsVision()) {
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
        return BoardEvent.tokenMoved(mapId, checked.placed(x, y, rotation), cmd.done());
    }

    /** Where the campaign lets tokens be put down; anywhere when the campaign is not found. */
    private TokenSnap snapOf(UUID sessionId) {
        return sessions.findById(sessionId).map(s -> s.getRules().tokenSnap()).orElse(TokenSnap.FREE);
    }

    /**
     * The GM gives a PC to a player, or to nobody (the GM). A player controls a character, not one token of it: every
     * token of the PC, on every map, goes to them, so the sheet (the character's) is theirs alone, and no copy on
     * another map keeps it for the one who had it. The events are the token's own first, then those of the copies
     * that changed.
     */
    public List<BoardEvent> assignOwner(ParticipantPrincipal actor, UUID sessionId, UUID mapId,
                                        AssignOwnerCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (token.getType() != TokenType.PC) {
            throw Errors.badRequest("Only PC tokens can be controlled by a player");
        }
        UUID owner = access.requireOwner(sessionId, cmd.ownerParticipantId());
        token.setOwnerParticipantId(owner);
        List<BoardEvent> events = new ArrayList<>();
        events.add(BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token))));
        for (Token copy : tokens.findByCharacterId(token.getCharacterId())) {
            if (!copy.getId().equals(token.getId()) && copy.getSessionId().equals(sessionId)
                    && copy.getType() == TokenType.PC && !Objects.equals(copy.getOwnerParticipantId(), owner)) {
                copy.setOwnerParticipantId(owner);
                events.add(BoardEvent.tokenUpdated(copy.getMapId(), tokenCache.dto(tokens.save(copy))));
            }
        }
        return events;
    }

    /**
     * Renames a token and sets its color and picture. The GM may edit any token; a player only a token they own. The
     * description is its character's, set with the sheet.
     */
    public BoardEvent updateToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, UpdateTokenCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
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
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token)));
    }

    /** The GM may remove any token; a player only one they own, and only while players may add tokens. */
    public BoardEvent removeToken(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RemoveTokenCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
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
        if (token.affectsVision()) {
            fog.autoRecalculate(mapId);
        }
        return BoardEvent.tokenRemoved(mapId, token.getId());
    }

    /** GM only: reveals an NPC to the players, or hides it from them again. PCs are always known to the players. */
    public BoardEvent setTokenRevealed(ParticipantPrincipal actor, UUID sessionId, UUID mapId, RevealTokenCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (token.getType() != TokenType.NPC) {
            throw Errors.badRequest("Only NPC tokens can be hidden from the players");
        }
        token.setRevealed(cmd.revealed());
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(tokens.save(token)));
    }

    public BoardEvent setVision(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetVisionCommand cmd) {
        access.gmMap(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        if (cmd.visionRadius() < 0 || cmd.visionRadius() > MAX_VISION_RADIUS) {
            throw Errors.badRequest("Vision must be between 0 and " + MAX_VISION_RADIUS + " squares");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        token.setVisionRadius(cmd.visionRadius());
        if (cmd.darkSight() != null) {
            token.setDarkSight(BoardValidation.darkSight(cmd.darkSight()));
        }
        Token saved = tokens.save(token);
        fog.autoRecalculate(mapId);
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(saved));
    }

    /** The light a token carries: for the GM, and for a player who may move it. */
    public BoardEvent setLight(ParticipantPrincipal actor, UUID sessionId, UUID mapId, SetTokenLightCommand cmd) {
        access.mapFor(actor, sessionId, mapId);
        if (cmd.tokenId() == null) {
            throw Errors.badRequest("Token id is required");
        }
        Token token = tokens.findByIdAndMapId(cmd.tokenId(), mapId)
                .orElseThrow(() -> Errors.notFound("Token not found"));
        if (!actor.isGm() && !access.mayMove(actor, sessionId, token)) {
            throw Errors.forbidden("You may not light this token");
        }
        token.setLight(BoardValidation.light(cmd.light()));
        Token saved = tokens.save(token);
        fog.autoRecalculate(mapId);
        return BoardEvent.tokenUpdated(mapId, tokenCache.dto(saved));
    }
}
