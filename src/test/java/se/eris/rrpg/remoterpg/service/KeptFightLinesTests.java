package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand.NewEntry;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.dto.CombatLogLine;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.repository.FightLogRepository;

import java.time.Instant;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Whose the lines of a fight are, as the database keeps only so many of what the players do (see {@link FightLog}). */
@ApplicationTest
class KeptFightLinesTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    TokenCommands tokens;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    CombatTracker combats;
    @Autowired
    FightLog log;
    @Autowired
    FightLogRepository kept;

    @Test
    void whatAPlayerDoesInAFightIsThePlayers_andWhatTheGmDoesIsNot() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Lines", "Alice");
        UUID sessionId = campaign.sessionId();
        UUID mapId = campaign.mapId();
        initiative.update(campaign.gm(), sessionId, InitiativeRules.DEFAULT);
        UUID hero = tokens.addToken(campaign.gm(), sessionId, mapId, Dtos.addToken(TokenType.PC, "Hero", null, 35, 35,
                "#ff0000", campaign.player().participantId(), null)).token().id();
        combats.start(campaign.gm(), sessionId, mapId, new CombatEntriesCommand(List.of(
                new NewEntry(List.of(hero), null, 20, null, null), new NewEntry(null, "Trap", 12, null, null),
                new NewEntry(null, "Fire", 5, null, null))));
        UUID fight = kept.going(sessionId, mapId).fight().orElseThrow();
        log.add(sessionId, mapId, Collections.nCopies(FightLog.KEPT_AT_ONCE / 2,
                new CombatLogLine(Instant.now(), 1, "Hero holds", false)), true);
        int before = lines(sessionId, mapId, fight);

        combats.hold(campaign.player(), sessionId, mapId, new CombatEntryCommand(null));
        assertThat(log.lines(sessionId, mapId, true)).last().extracting(CombatLogLine::text).asString()
                .contains("Trap");
        assertThat(lines(sessionId, mapId, fight)).isEqualTo(before);

        combats.next(campaign.gm(), sessionId, mapId, new CombatEntryCommand(null));
        assertThat(lines(sessionId, mapId, fight)).isGreaterThan(before);
    }

    private int lines(UUID sessionId, UUID mapId, UUID fight) {
        assertThat(kept.going(sessionId, mapId).fight()).contains(fight); // has what waits sent first
        return kept.lines(List.of(fight), true, 100_000).size();
    }
}
