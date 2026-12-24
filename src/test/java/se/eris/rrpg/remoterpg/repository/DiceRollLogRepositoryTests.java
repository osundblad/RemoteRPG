package se.eris.rrpg.remoterpg.repository;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import se.eris.rrpg.remoterpg.TestCampaign;
import se.eris.rrpg.remoterpg.TestcontainersConfiguration;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.SessionService;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The rolls' rows: a roll's id is the client's, its row's key the campaign's own. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class DiceRollLogRepositoryTests {

    @Autowired
    private DiceRollLogRepository rolls;
    @Autowired
    private SessionService sessions;
    @Autowired
    private BoardSnapshots snapshots;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private PlatformTransactionManager transactions;

    private static RollDto roll(UUID id, TestCampaign campaign, String by, boolean hidden) {
        return new RollDto(id, campaign.gm().participantId(), by, "d20", List.of(), hidden, Instant.now(), List.of(),
                false, null);
    }

    @Test
    void twoCampaignsMayHaveARollWithTheSameId() {
        TestCampaign one = TestCampaign.create(sessions, snapshots, "One");
        TestCampaign other = TestCampaign.create(sessions, snapshots, "Other");
        UUID id = UUID.randomUUID();

        rolls.insert(one.sessionId(), roll(id, one, "Ann", true));
        rolls.insert(other.sessionId(), roll(id, other, "Bo", true));
        rolls.update(other.sessionId(), roll(id, other, "Bo", false));

        assertThat(rolls.latest(one.sessionId(), 9)).singleElement().satisfies(roll -> {
            assertThat(roll.id()).isEqualTo(id);
            assertThat(roll.name()).isEqualTo("Ann");
            assertThat(roll.hidden()).isTrue();
        });
        assertThat(rolls.latest(other.sessionId(), 9)).singleElement().satisfies(roll -> {
            assertThat(roll.id()).isEqualTo(id);
            assertThat(roll.name()).isEqualTo("Bo");
            assertThat(roll.hidden()).isFalse();
        });
    }

    /** The rolls kept until 2026-12-24 have their id as the key. */
    @Test
    void aRollKeptWithItsIdAsTheKeyIsChangedToo() {
        TestCampaign campaign = TestCampaign.create(sessions, snapshots, "Old");
        UUID id = UUID.randomUUID();
        rolls.insert(campaign.sessionId(), roll(id, campaign, "Ann", true));
        new TransactionTemplate(transactions).executeWithoutResult(_ -> jdbc.update(
                "update dice_roll set id = ? where session_id = ?", id, campaign.sessionId()));

        rolls.update(campaign.sessionId(), roll(id, campaign, "Ann", false));

        assertThat(rolls.latest(campaign.sessionId(), 9)).singleElement()
                .satisfies(roll -> assertThat(roll.hidden()).isFalse());
    }

    @Test
    void theKeyIsAlwaysTheSame_andMarkedAsOneOfOnesOwn() {
        UUID campaign = UUID.randomUUID();
        UUID roll = UUID.randomUUID();

        UUID key = DiceRollLogRepository.key(campaign, roll);

        assertThat(key).isEqualTo(DiceRollLogRepository.key(campaign, roll))
                .isNotEqualTo(DiceRollLogRepository.key(roll, campaign));
        assertThat(key.version()).isEqualTo(8);
        assertThat(key.variant()).isEqualTo(2);
    }
}
