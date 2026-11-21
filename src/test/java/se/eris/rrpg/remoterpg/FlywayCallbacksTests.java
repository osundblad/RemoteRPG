package se.eris.rrpg.remoterpg;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import se.eris.rrpg.remoterpg.config.BeforeV86ProjectNames;

import static org.assertj.core.api.Assertions.assertThat;

/** The app migrates its database with the guard before V86, not only the migration tests. */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class FlywayCallbacksTests {

    @Autowired
    Flyway flyway;

    @Test
    void theAppsFlywayRenamesClashingProjectsBeforeV86() {
        assertThat(flyway.getConfiguration().getCallbacks()).hasAtLeastOneElementOfType(BeforeV86ProjectNames.class);
    }
}
