package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;

/**
 * Who may do what on a map: the checks the board commands share. The server decides, never the client. It runs in
 * the transaction of the command that asks.
 */
@Component
public class BoardAccess {

    /** What is said of an image id that is not one the campaign has, or that the one asking may use. */
    static final String UNKNOWN_IMAGE = "Unknown image";

    private final ParticipantRepository participants;
    private final GameSessionRepository sessions;
    private final GameMapRepository maps;
    private final KnownPictures pictures;

    public BoardAccess(ParticipantRepository participants, GameSessionRepository sessions, GameMapRepository maps,
                       KnownPictures pictures) {
        this.participants = participants;
        this.sessions = sessions;
        this.maps = maps;
        this.pictures = pictures;
    }

    /**
     * The map a participant works on, which has tokens, walls and the rest: travel maps are refused, so that a command
     * made for the others cannot reach them. Players cannot even tell that a map they have not been shown exists.
     */
    GameMap mapFor(ParticipantPrincipal actor, UUID sessionId, @Nullable UUID mapId) {
        GameMap map = anyMapFor(actor, sessionId, mapId);
        if (map.isTravel()) {
            throw Errors.badRequest("That cannot be done on a travel map");
        }
        return map;
    }

    /** As {@link #mapFor}, for the GM. */
    GameMap gmMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Authorization.requireGm(actor, sessionId);
        return mapFor(actor, sessionId, mapId);
    }

    /** The map of either kind that the GM works on, for what every map has: its name, its tab, its file. */
    GameMap gmAnyMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Authorization.requireGm(actor, sessionId);
        return anyMapFor(actor, sessionId, mapId);
    }

    /** The travel map the GM works on; any other map is refused. */
    GameMap gmTravelMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Authorization.requireGm(actor, sessionId);
        return travelMapFor(actor, sessionId, mapId);
    }

    /** The travel map a participant is on; any other map is refused, and to a player one not shown to them. */
    GameMap travelMapFor(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        GameMap map = anyMapFor(actor, sessionId, mapId);
        if (!map.isTravel()) {
            throw Errors.badRequest("That can only be done on a travel map");
        }
        return map;
    }

    /**
     * The map of either kind that a participant points or measures on, or whose PC of their own they change, as
     * {@link #mapFor}: only for what a travel map has too.
     */
    GameMap anyMapFor(ParticipantPrincipal actor, UUID sessionId, @Nullable UUID mapId) {
        Authorization.requireMember(actor, sessionId);
        GameMap map = mapId == null ? null : maps.findByIdAndSessionId(mapId, sessionId).orElse(null);
        if (map == null || (!actor.isGm() && !map.isRevealed())) {
            throw Errors.notFound("Map not found");
        }
        return map;
    }

    /** Why a player is refused anything on the maps while the GM has frozen the players. */
    static final String FROZEN = "The game master has paused the players' moves";

    /**
     * Whether a player may change where a token stands and what it sees: move or turn it, raise or lower it, resize it,
     * or light it. A PC token they own, or any PC token when the GM enabled that option; none while the players are
     * frozen ({@link #requireNotFrozen}, which callers check first to say why).
     */
    boolean mayPlace(ParticipantPrincipal actor, UUID sessionId, Token token) {
        if (token.getType() != TokenType.PC) {
            return false;
        }
        CampaignRules rules = sessions.findById(sessionId).map(GameSession::getRules).orElse(null);
        if (rules == null || rules.playersFrozen()) {
            return false;
        }
        return controls(actor, token) || rules.playersMoveAnyPc();
    }

    /**
     * Refuses a player anything on the maps while the GM has frozen the players: moving, turning, resizing, lighting
     * or raising a PC, adding or removing one, moving an object. Their sheets still work.
     */
    void requireNotFrozen(ParticipantPrincipal actor, UUID sessionId) {
        if (!actor.isGm() && sessions.findById(sessionId).map(s -> s.getRules().playersFrozen()).orElse(false)) {
            throw Errors.forbidden(FROZEN);
        }
    }

    /** Whether the participant controls a token of this type and owner: a PC token of theirs. */
    static boolean controls(ParticipantPrincipal actor, TokenType type, UUID ownerParticipantId) {
        return type == TokenType.PC && actor.participantId().equals(ownerParticipantId);
    }

    /**
     * Whether the participant controls the token: a PC token of theirs. Only PCs are ever given an owner, so this is
     * whether they own it.
     */
    static boolean controls(ParticipantPrincipal actor, Token token) {
        return controls(actor, token.getType(), token.getOwnerParticipantId());
    }

    /** Whether the GM lets players add tokens in the campaign; not when the campaign is not found. */
    boolean playersAddTokens(UUID sessionId) {
        return sessions.findById(sessionId).map(s -> s.getRules().playersAddTokens()).orElse(false);
    }

    /** Refuses a player adding tokens (or putting back those they deleted) while the GM does not let players. */
    void requirePlayersAddTokens(UUID sessionId) {
        if (!playersAddTokens(sessionId)) {
            throw Errors.forbidden("The game master has not allowed players to add tokens");
        }
    }

    /** Refuses an image id that is not one of the campaign's images; none (null) is fine. */
    void requireImageOrNone(UUID sessionId, @Nullable UUID imageId) {
        if (imageId != null) {
            requireImage(sessionId, imageId);
        }
    }

    /** Refuses an image id that is none (null) or not one of the campaign's images. */
    void requireImage(UUID sessionId, UUID imageId) {
        if (!pictures.has(sessionId, imageId)) {
            throw Errors.badRequest(UNKNOWN_IMAGE);
        }
    }

    /**
     * Whether the image id is one of the campaign's images (none, null, is not), as the database has it now: for an
     * undo, which puts a picture back only when it is still there, however it went.
     */
    boolean hasImage(UUID sessionId, @Nullable UUID imageId) {
        return pictures.stored(sessionId, imageId);
    }

    /**
     * Players draw only while the campaign has the Draw tool and its GM lets them: with Draw off the rule is out of the
     * GM's sight (it stays as it was), so the tool being off is what keeps players from drawing then.
     */
    void requireMayDraw(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        mapFor(actor, sessionId, mapId);
        if (actor.isGm()) {
            return;
        }
        CampaignRules rules = sessions.findById(sessionId).map(GameSession::getRules).orElse(null);
        if (rules == null || !rules.has(BoardTool.DRAW)) {
            throw Errors.forbidden("Draw is not on in this campaign");
        }
        if (!rules.playersDraw()) {
            throw Errors.forbidden("The game master has not allowed players to draw");
        }
    }

    /** Returns the owner id after checking it is a player of this session; null means "nobody". */
    @Nullable UUID requireOwner(UUID sessionId, @Nullable UUID ownerId) {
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
}
