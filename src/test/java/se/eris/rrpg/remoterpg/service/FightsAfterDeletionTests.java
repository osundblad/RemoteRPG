package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.domain.InitiativeRules;
import se.eris.rrpg.remoterpg.dto.AddMapCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand;
import se.eris.rrpg.remoterpg.dto.CombatEntriesCommand.NewEntry;
import se.eris.rrpg.remoterpg.dto.CombatEntryCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What is kept in memory of a fight goes with its map and its campaign, once their deletion is committed. */
@ApplicationTest
class FightsAfterDeletionTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    CampaignInitiative initiative;
    @Autowired
    CombatTracker combats;
    @Autowired
    MapService maps;
    @Autowired
    FightHistory history;
    @Autowired
    FightLog log;
    @Autowired
    PlatformTransactionManager transactions;

    UUID sessionId;
    UUID mapId;
    ParticipantPrincipal gm;

    @BeforeEach
    void aFightWithATurnTaken() {
        TestCampaign campaign = TestCampaign.create(sessions, members, snapshots, "Fights", "Alice");
        sessionId = campaign.sessionId();
        mapId = campaign.mapId();
        gm = campaign.gm();
        initiative.update(gm, sessionId, InitiativeRules.DEFAULT);
        combats.start(gm, sessionId, mapId, new CombatEntriesCommand(List.of(
                new NewEntry(null, "Trap", 12, null, null), new NewEntry(null, "Fire", 5, null, null))));
        combats.next(gm, sessionId, mapId, new CombatEntryCommand(null));
        assertThat(history.kept(mapId)).isPositive();
        assertThat(log.lines(sessionId, mapId, true)).isNotEmpty();
    }

    private void inFailingTransaction(Runnable work) {
        assertThatThrownBy(() -> new TransactionTemplate(transactions).executeWithoutResult(_ -> {
            work.run();
            throw new IllegalStateException("The commit fails");
        })).hasMessage("The commit fails");
    }

    @Test
    void aDeletedMapForgetsItsFight_unlessTheDeletionFails() {
        maps.addMap(gm, sessionId, new AddMapCommand("Cellar"));

        inFailingTransaction(() -> maps.removeMap(gm, sessionId, mapId));
        assertThat(history.kept(mapId)).isPositive();

        maps.removeMap(gm, sessionId, mapId);
        assertThat(history.kept(mapId)).isZero();
    }

    @Test
    void aDeletedCampaignForgetsItsFights_unlessTheDeletionFails() {
        inFailingTransaction(() -> sessions.deleteCampaign(sessionId));
        assertThat(history.kept(mapId)).isPositive();

        sessions.deleteCampaign(sessionId);
        assertThat(history.kept(mapId)).isZero();
        assertThat(log.lines(sessionId, mapId, true)).isEmpty();
    }
}
