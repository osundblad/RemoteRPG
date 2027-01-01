package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.convert.ApplicationConversionService;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

/** How long what is deleted stays in the trash, as a server is told. */
class TrashTimesTests {

    /** Times are read as the app itself reads them, such as 30d. */
    private final ApplicationContextRunner app = new ApplicationContextRunner()
            .withInitializer(context -> context.getBeanFactory()
                    .setConversionService(ApplicationConversionService.getSharedInstance()))
            .withUserConfiguration(TrashTimes.class);

    @Test
    void aCampaignStaysThirtyDaysAndAPictureSeven_whenNothingIsSaid() {
        app.run(context -> {
            assertThat(context.getBean(TrashTimes.class).campaigns()).isEqualTo(TrashTimes.CAMPAIGNS).hasDays(30);
            assertThat(context.getBean(TrashTimes.class).library()).isEqualTo(TrashTimes.LIBRARY).hasDays(7);
        });
    }

    @Test
    void eachStaysAsLongAsIsSaid() {
        app.withPropertyValues("rrpg.campaigns.trash-time=1d", "rrpg.library.trash-time=48h").run(context -> {
            assertThat(context.getBean(TrashTimes.class).campaigns()).isEqualTo(Duration.ofDays(1));
            assertThat(context.getBean(TrashTimes.class).library()).isEqualTo(Duration.ofDays(2));
        });
    }

    /** The pages tell days. A number alone is read as milliseconds: 30 would empty the trash at once. */
    @ParameterizedTest
    @ValueSource(strings = {"0d", "-1d", "36h", "30", "3651d"})
    void theAppDoesNotStartWithATimeThatIsNotWholeDays(String time) {
        for (String setting : new String[] {"rrpg.campaigns.trash-time", "rrpg.library.trash-time"}) {
            app.withPropertyValues(setting + "=" + time).run(context -> assertThat(context).getFailure().rootCause()
                    .hasMessage(setting + " must be whole days, from 1d to 3650d"));
        }
    }
}
