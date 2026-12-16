package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Component;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;

/**
 * Who may do what on a map: the checks the board commands share. The server decides, never the client. It runs in
 * the transaction of the command that asks.
 */
@Component
public class BoardAccess {

    private final ParticipantRepository participants;
    private final GameSessionRepository sessions;
    private final GameMapRepository maps;
    private final StoredImageRepository images;

    public BoardAccess(ParticipantRepository participants, GameSessionRepository sessions, GameMapRepository maps,
                       StoredImageRepository images) {
        this.participants = participants;
        this.sessions = sessions;
        this.maps = maps;
        this.images = images;
    }

    /**
     * The map a participant works on. Players cannot even tell that a map they have not been shown exists.
     */
    GameMap mapFor(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Authorization.requireMember(actor, sessionId);
        GameMap map = mapId == null ? null : maps.findByIdAndSessionId(mapId, sessionId).orElse(null);
        if (map == null || (!actor.isGm() && !map.isRevealed())) {
            throw Errors.notFound("Map not found");
        }
        return map;
    }

    GameMap gmMap(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        Authorization.requireGm(actor, sessionId);
        return mapFor(actor, sessionId, mapId);
    }

    /** A player may move a PC token they own, or any PC token when the GM enabled that option. */
    boolean mayMove(ParticipantPrincipal actor, UUID sessionId, Token token) {
        if (token.getType() != TokenType.PC) {
            return false;
        }
        if (controls(actor, token)) {
            return true;
        }
        return sessions.findById(sessionId).map(s -> s.getRules().playersMoveAnyPc()).orElse(false);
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
    void requireImageOrNone(UUID sessionId, UUID imageId) {
        if (imageId != null) {
            requireImage(sessionId, imageId);
        }
    }

    /** Refuses an image id that is none (null) or not one of the campaign's images. */
    void requireImage(UUID sessionId, UUID imageId) {
        if (!hasImage(sessionId, imageId)) {
            throw Errors.badRequest("Unknown image");
        }
    }

    /** Whether the image id is one of the campaign's images (none, null, is not). */
    boolean hasImage(UUID sessionId, UUID imageId) {
        return imageId != null && images.existsByIdAndSessionId(imageId, sessionId);
    }

    void requireMayDraw(ParticipantPrincipal actor, UUID sessionId, UUID mapId) {
        mapFor(actor, sessionId, mapId);
        if (!actor.isGm() && !sessions.findById(sessionId).map(s -> s.getRules().playersDraw()).orElse(false)) {
            throw Errors.forbidden("The game master has not allowed players to draw");
        }
    }

    /** Returns the owner id after checking it is a player of this session; null means "nobody". */
    UUID requireOwner(UUID sessionId, UUID ownerId) {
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
