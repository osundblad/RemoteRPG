package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.flyway.autoconfigure.FlywayMigrationStrategy;
import se.eris.rrpg.remoterpg.config.BaselinedHistory;

import static org.assertj.core.api.Assertions.assertThat;

/** The app itself takes over a database from before the baseline as it migrates, not only the migration tests. */
@ApplicationTest
class BaselinedHistoryInTheAppTests {

    @Autowired
    FlywayMigrationStrategy strategy;

    @Test
    void theAppMigratesWithIt() {
        assertThat(strategy).isInstanceOf(BaselinedHistory.class);
    }
}
