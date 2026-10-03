package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardSnapshot;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.WallDto;
import se.eris.rrpg.remoterpg.fog.FogContext;
import se.eris.rrpg.remoterpg.repository.WallRepository;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.StoredImageRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.security.SecureRandom;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
@Transactional
public class SessionService {

    /** No 0/O/1/I/L so codes are easy to read out loud. */
    private static final String CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final int CODE_LENGTH = 8;
    static final int MAX_WORLD_SIZE = 20_000;

    private final SecureRandom random = new SecureRandom();
    private final GameSessionRepository sessions;
    private final ParticipantRepository participants;
    private final TokenRepository tokens;
    private final StrokeRepository strokes;
    private final StoredImageRepository images;
    private final WallRepository walls;
    private final FogService fog;

    public SessionService(GameSessionRepository sessions, ParticipantRepository participants,
                          TokenRepository tokens, StrokeRepository strokes, StoredImageRepository images,
                          WallRepository walls, FogService fog) {
        this.walls = walls;
        this.fog = fog;
        this.sessions = sessions;
        this.participants = participants;
        this.tokens = tokens;
        this.strokes = strokes;
        this.images = images;
    }

    public SessionInfo create(CreateSessionRequest request) {
        GameSession session = sessions.save(new GameSession(request.sessionName().trim(), newJoinCode()));
        Participant gm = participants.save(new Participant(session.getId(), request.displayName().trim(), Role.GM));
        return info(session, gm);
    }

    public record JoinResult(SessionInfo info, ParticipantDto participant) {
    }

    public JoinResult join(JoinSessionRequest request) {
        String code = request.joinCode().trim().toUpperCase(Locale.ROOT);
        GameSession session = sessions.findByJoinCode(code)
                .orElseThrow(() -> Errors.notFound("No session with that join code"));
        Participant player = participants.save(
                new Participant(session.getId(), request.displayName().trim(), Role.PLAYER));
        return new JoinResult(info(session, player), ParticipantDto.from(player));
    }

    @Transactional(readOnly = true)
    public SessionInfo me(ParticipantPrincipal actor) {
        GameSession session = sessions.findById(actor.sessionId())
                .orElseThrow(() -> Errors.notFound("Session no longer exists"));
        Participant participant = participants.findByIdAndSessionId(actor.participantId(), actor.sessionId())
                .orElseThrow(() -> Errors.notFound("Participant no longer exists"));
        return info(session, participant);
    }

    @Transactional(readOnly = true)
    public BoardSnapshot snapshot(ParticipantPrincipal actor, UUID sessionId) {
        Access.requireMember(actor, sessionId);
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        // The GM sees everything; players only what the fog lets through (and only doors, never walls). Hidden
        // things are left out here: they are never sent and then hidden by the client.
        FogContext known = actor.isGm() ? FogContext.disabled() : fog.context(sessionId);
        return new BoardSnapshot(
                session.getId(),
                session.getName(),
                actor.isGm() ? session.getJoinCode() : null,
                session.getMapImageId(),
                BoardService.settingsOf(session),
                tokens.findBySessionIdOrderByCreatedAt(sessionId).stream()
                        .filter(t -> known.tokenVisible(t.getType(), t.getX(), t.getY()))
                        .map(TokenDto::from).toList(),
                strokes.findBySessionIdOrderByCreatedAt(sessionId).stream()
                        .map(StrokeDto::from)
                        .filter(s -> known.strokeVisible(s.points()))
                        .toList(),
                walls.findBySessionIdOrderByCreatedAt(sessionId).stream()
                        .map(WallDto::from)
                        .filter(w -> actor.isGm()
                                || known.doorVisible(w.kind(), w.x1(), w.y1(), w.x2(), w.y2()))
                        .toList(),
                fog.context(sessionId).toDto(),
                participants.findBySessionIdOrderByCreatedAt(sessionId).stream().map(ParticipantDto::from).toList());
    }

    public UUID setMap(ParticipantPrincipal actor, UUID sessionId, UUID imageId, int width, int height) {
        Access.requireGm(actor, sessionId);
        if (!images.existsByIdAndSessionId(imageId, sessionId)) {
            throw Errors.badRequest("Unknown image");
        }
        GameSession session = sessions.findById(sessionId)
                .orElseThrow(() -> Errors.notFound("Session not found"));
        if (width < 100 || height < 100 || width > MAX_WORLD_SIZE || height > MAX_WORLD_SIZE) {
            throw Errors.badRequest("Map size must be between 100 and " + MAX_WORLD_SIZE + " pixels");
        }
        FogContext before = fog.context(sessionId);
        session.setMapImageId(imageId);
        session.setWorldWidth(width);
        session.setWorldHeight(height);
        fog.onMapChanged(session, before);
        return imageId;
    }

    private SessionInfo info(GameSession session, Participant participant) {
        return new SessionInfo(
                session.getId(),
                session.getName(),
                participant.getRole() == Role.GM ? session.getJoinCode() : null,
                participant.getId(),
                participant.getDisplayName(),
                participant.getRole());
    }

    private String newJoinCode() {
        String code;
        do {
            StringBuilder sb = new StringBuilder(CODE_LENGTH);
            for (int i = 0; i < CODE_LENGTH; i++) {
                sb.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
            }
            code = sb.toString();
        } while (sessions.existsByJoinCode(code));
        return code;
    }
}
