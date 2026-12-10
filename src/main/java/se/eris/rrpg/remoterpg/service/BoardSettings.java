package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * The campaign's board rules the GM sets: who may move PCs, add tokens and draw, how thick doors are, and where tokens
 * may be put down.
 */
@Service
@Transactional
public class BoardSettings {

    private final GameSessionRepository sessions;

    public BoardSettings(GameSessionRepository sessions) {
        this.sessions = sessions;
    }

    /**
     * GM only: changes the rules given and keeps the rest as they are now, the campaign locked meanwhile, so changes
     * made at the same time (or one after the other before the first came back to the client) all stay.
     */
    public BoardEvent updateSettings(ParticipantPrincipal actor, UUID sessionId, SettingsChange change) {
        Authorization.requireGm(actor, sessionId);
        Integer thickness = change.doorThickness();
        if (thickness != null) {
            requireDoorThickness(thickness);
        }
        if (change.mediumWallThickness() != null) {
            BoardValidation.requireWallThickness(change.mediumWallThickness());
        }
        if (change.thickWallThickness() != null) {
            BoardValidation.requireWallThickness(change.thickWallThickness());
        }
        GameSession session = sessions.require(sessionId);
        CampaignRules rules = session.getRules();
        if (change.playersMoveAnyPc() != null) {
            rules = rules.withPlayersMoveAnyPc(change.playersMoveAnyPc());
        }
        if (change.playersAddTokens() != null) {
            rules = rules.withPlayersAddTokens(change.playersAddTokens());
        }
        if (change.playersDraw() != null) {
            rules = rules.withPlayersDraw(change.playersDraw());
        }
        if (thickness != null) {
            rules = rules.withDoorThickness(thickness);
        }
        if (change.tokenSnap() != null) {
            rules = rules.withTokenSnap(change.tokenSnap());
        }
        if (change.mediumWallThickness() != null) {
            rules = rules.withMediumWallThickness(change.mediumWallThickness());
        }
        if (change.thickWallThickness() != null) {
            rules = rules.withThickWallThickness(change.thickWallThickness());
        }
        session.setRules(rules);
        return BoardEvent.settingsChanged(settingsOf(session));
    }

    public static SessionSettings settingsOf(GameSession session) {
        CampaignRules rules = session.getRules();
        return new SessionSettings(rules.playersMoveAnyPc(), rules.playersAddTokens(), rules.playersDraw(),
                rules.doorThickness(), rules.tokenSnap(), rules.initiative(), rules.mediumWallThickness(),
                rules.thickWallThickness(), rules.campaignImageId(), rules.tests());
    }
}
