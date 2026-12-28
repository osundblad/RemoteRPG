package se.eris.rrpg.remoterpg.web;

import org.springframework.util.unit.DataSize;
import se.eris.rrpg.remoterpg.service.HeavyWork;
import tools.jackson.databind.json.JsonMapper;

import java.time.Duration;

/** Gives the tests of controllers {@link LargeAnswers} of their own. */
final class LargeAnswersProbe {

    private LargeAnswersProbe() {
    }

    /** Answers that may take so many bytes in all. */
    static LargeAnswers answers(HeavyWork heavy, long inAll) {
        return new LargeAnswers(heavy, JsonMapper.builder().build(), inAll, DataSize.ofKilobytes(64),
                Duration.ofSeconds(30), System::nanoTime);
    }
}
