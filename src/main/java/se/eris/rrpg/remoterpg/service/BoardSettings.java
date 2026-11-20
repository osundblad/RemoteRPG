package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * The campaign's board rules the GM sets: who may move PCs, add tokens and draw, and how thick doors are.
 */
@Service
@Transactional
public class BoardSettings {

    private final GameSessionRepository sessions;

    public BoardSettings(GameSessionRepository sessions) {
        this.sessions = sessions;
    }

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
}
