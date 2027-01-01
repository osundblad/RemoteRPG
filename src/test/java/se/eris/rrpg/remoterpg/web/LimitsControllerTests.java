package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.util.unit.DataSize;
import se.eris.rrpg.remoterpg.service.Limits;
import se.eris.rrpg.remoterpg.service.TrashTimes;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

/** What the app's pages are told of how the server is configured. */
class LimitsControllerTests {

    @Test
    void theDaysInTheTrashAreThoseConfigured() {
        LimitsController controller = new LimitsController(
                new Limits(DataSize.ofMegabytes(20), DataSize.ofMegabytes(100)),
                new TrashTimes(Duration.ofDays(90), Duration.ofDays(1)));

        assertThat(controller.limits()).containsEntry("campaignTrashDays", 90L).containsEntry("libraryTrashDays", 1L)
                .containsKey("tokensPerMap");
    }
}
