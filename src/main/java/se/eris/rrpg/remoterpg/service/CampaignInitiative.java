package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Whether a campaign uses initiative, and how its fights decide who acts when ({@link InitiativeRules}). The fights on
 * its maps are {@link CombatTracker}'s.
 */
@Service
@Transactional
public class CampaignInitiative {

    private final GameSessionRepository sessions;
    private final CampaignStatRepository stats;

    public CampaignInitiative(GameSessionRepository sessions, CampaignStatRepository stats) {
        this.sessions = sessions;
        this.stats = stats;
    }

    /**
     * Saves the campaign's initiative rules (GM), or turns initiative off with null; the fights going on carry on by
     * the defaults. The formulas are checked against the campaign's stats, attributes and derived values. Everybody
     * gets the settings with the rules as stored.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, @Nullable InitiativeRules rules) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        if (rules != null) {
            check(rules, session.getRules(), stats.findBySessionIdOrderBySortOrder(sessionId));
        }
        session.setRules(session.getRules().withInitiative(rules));
        sessions.save(session);
        return BoardEvent.settingsChanged(BoardSettings.settingsOf(session));
    }

    /**
     * Refuses rules whose formulas read what the campaign's sheets do not have (its stats, attributes and derived
     * values), or that do not work out to a number.
     */
    static void check(InitiativeRules rules, CampaignRules campaign, List<CampaignStat> stats) {
        Set<String> readable = new HashSet<>();
        stats.forEach(s -> readable.add(s.getAbbreviation()));
        readable.addAll(SheetFields.keys(campaign.fields()));
        try {
            InitiativeRolls.validate(rules, SheetFormulas.names(readable,
                    campaign.derivedValues().stream().map(DerivedValue::name).toList()));
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest(e.getMessage());
        }
    }
}
