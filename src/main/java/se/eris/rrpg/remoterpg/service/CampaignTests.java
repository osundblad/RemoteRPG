package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.CampaignStat;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.TestRules;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.repository.CampaignStatRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/** How a campaign rolls and judges the tests rolled from its sheets ({@link TestRules}, rolled by {@link SheetRolls}). */
@Service
@Transactional
public class CampaignTests {

    private final GameSessionRepository sessions;
    private final CampaignStatRepository stats;

    public CampaignTests(GameSessionRepository sessions, CampaignStatRepository stats) {
        this.sessions = sessions;
        this.stats = stats;
    }

    /**
     * Saves the campaign's test rules (GM), the defaults for null. The formulas are checked against the campaign's
     * stats, attributes and derived values. Everybody gets the settings with the rules as stored.
     */
    public BoardEvent update(ParticipantPrincipal actor, UUID sessionId, @Nullable TestRules rules) {
        Authorization.requireGm(actor, sessionId);
        GameSession session = sessions.require(sessionId);
        TestRules tests = rules == null ? TestRules.DEFAULT : rules;
        check(tests, session.getRules(), stats.findBySessionIdOrderBySortOrder(sessionId));
        session.setRules(session.getRules().withTests(tests));
        sessions.save(session);
        return BoardEvent.settingsChanged(BoardSettings.settingsOf(session));
    }

    /** Refuses rules whose formulas read what the campaign's sheets do not have, or that do not give a number. */
    static void check(TestRules rules, CampaignRules campaign, List<CampaignStat> stats) {
        Set<String> readable = new HashSet<>();
        stats.forEach(s -> readable.add(s.getAbbreviation()));
        readable.addAll(SheetFields.keys(campaign.fields()));
        try {
            SheetTests.validate(rules, SheetFormulas.names(readable,
                    campaign.derivedValues().stream().map(DerivedValue::name).toList()));
        } catch (IllegalArgumentException e) {
            throw Errors.badRequest(e.getMessage());
        }
    }
}
