package se.eris.rrpg.remoterpg.config;

import org.jspecify.annotations.Nullable;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * How many threads work out what is in view and what is lit (see {@code FogThreads}): more let more campaigns be worked
 * out at the same time, and leave fewer processors to everything else.
 *
 * @param threads        how many work for the background, and as many more for the maps that take long
 * @param requestThreads how many work for what requests ask for; half the processors unless set
 */
@ConfigurationProperties(prefix = "rrpg.fog")
public record FogProperties(@Nullable Integer threads, @Nullable Integer requestThreads) {

    /** With one, a campaign whose map takes its time would keep all the others waiting. */
    static final int FEWEST = 2;
    static final int MOST = 256;
    /** What a server has that is told nothing. */
    public static final FogProperties DEFAULTS = new FogProperties(null, null);

    public FogProperties {
        threads = threads == null ? Integer.valueOf(FEWEST) : threads;
        requestThreads = requestThreads == null
                ? Integer.valueOf(Math.clamp(Runtime.getRuntime().availableProcessors() / 2, FEWEST, MOST))
                : requestThreads;
        requireBetween("threads", threads);
        requireBetween("request-threads", requestThreads);
    }

    private static void requireBetween(String setting, int threads) {
        if (threads < FEWEST || threads > MOST) {
            throw new IllegalArgumentException("rrpg.fog." + setting + " must be from " + FEWEST + " to " + MOST);
        }
    }
}
