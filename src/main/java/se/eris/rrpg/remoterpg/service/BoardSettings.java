package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.Distances;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.SessionSettings;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

import static se.eris.rrpg.remoterpg.service.BoardValidation.*;

/**
 * The campaign's board rules the GM sets: who may move PCs, add tokens and draw, how thick doors are, where tokens
 * may be put down, how distances are counted, which tools the board has, and how large token
 * pictures are made.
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
        Integer pictureSize = change.tokenPictureSize();
        if (pictureSize != null && !CampaignRules.TOKEN_PICTURE_SIZES.contains(pictureSize)) {
            throw Errors.badRequest("Token pictures can be 128, 256 or 512 pixels");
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
        if (change.mediumWallThickness() != null) {
            rules = rules.withMediumWallThickness(change.mediumWallThickness());
        }
        if (change.thickWallThickness() != null) {
            rules = rules.withThickWallThickness(change.thickWallThickness());
        }
        if (change.safetyCard() != null) {
            rules = rules.withSafetyCard(change.safetyCard());
        }
        if (change.playersFrozen() != null) {
            rules = rules.withPlayersFrozen(change.playersFrozen());
        }
        if (pictureSize != null) {
            rules = rules.withTokenPictureSize(pictureSize);
        }
        if (change.tools() != null && !change.tools().isEmpty()) {
            EnumSet<BoardTool> tools = EnumSet.noneOf(BoardTool.class);
            tools.addAll(rules.tools());
            change.tools().forEach((tool, on) -> {
                if (Boolean.TRUE.equals(on)) {
                    tools.add(tool);
                } else if (Boolean.FALSE.equals(on)) {
                    tools.remove(tool);
                }
            });
            rules = rules.withTools(tools);
        }
        session.setRules(rules);
        return BoardEvent.settingsChanged(settingsOf(session));
    }

    /**
     * GM only: saves how the campaign counts distances, the defaults for null, and gives everybody the settings with
     * them as stored.
     */
    public BoardEvent updateDistances(ParticipantPrincipal actor, UUID sessionId, @Nullable Distances distances) {
        Authorization.requireGm(actor, sessionId);
        Distances saved = distances == null ? Distances.DEFAULT : distances;
        requireScale(saved.square());
        GameSession session = sessions.require(sessionId);
        session.setRules(session.getRules().withDistances(saved));
        return BoardEvent.settingsChanged(settingsOf(session));
    }

    /**
     * Turns the tools on that what a campaign was made with needs (a file's walls), for a campaign nobody is in yet, so
     * nobody needs to hear of it.
     */
    public void turnOnForNewCampaign(UUID sessionId, Set<BoardTool> tools) {
        GameSession session = sessions.require(sessionId);
        session.setRules(session.getRules().withToolsOn(tools));
    }

    public static @NonNull SessionSettings settingsOf(GameSession session) {
        CampaignRules rules = session.getRules();
        return new SessionSettings(rules.playersMoveAnyPc(), rules.playersAddTokens(), rules.playersDraw(),
                rules.doorThickness(), rules.tokenSnap(), rules.initiative(), rules.mediumWallThickness(),
                rules.thickWallThickness(), rules.campaignImageId(), rules.tests(), rules.distances(),
                rules.safetyCard(), session.getTime().withoutWaiting(), rules.playersFrozen(), rules.tools(),
                rules.tokenPictureSize());
    }
}
