package se.eris.rrpg.remoterpg.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * How long what was deleted waits in the trash, where it can be restored, before it is deleted for good: as the server
 * is configured, in whole days, as the app's pages tell them ({@code GET /api/limits}). A shorter time counts for what
 * is in the trash already too.
 */
@Component
public class TrashTimes {

    /** What the two are unless set; the frontend has the same ({@code core/limits.ts}). */
    public static final Duration CAMPAIGNS = Duration.ofDays(30);
    public static final Duration LIBRARY = Duration.ofDays(7);
    /** Ten years. */
    private static final Duration LONGEST = Duration.ofDays(3650);

    private final Duration campaigns;
    private final Duration library;

    public TrashTimes(@Value("${rrpg.campaigns.trash-time:30d}") Duration campaigns,
                      @Value("${rrpg.library.trash-time:7d}") Duration library) {
        this.campaigns = requireDays("rrpg.campaigns.trash-time", campaigns);
        this.library = requireDays("rrpg.library.trash-time", library);
    }

    private static Duration requireDays(String setting, Duration time) {
        if (!time.equals(Duration.ofDays(time.toDays())) || time.compareTo(Duration.ofDays(1)) < 0
                || time.compareTo(LONGEST) > 0) {
            throw new IllegalArgumentException(setting + " must be whole days, from 1d to " + LONGEST.toDays() + "d");
        }
        return time;
    }

    /** How long a deleted campaign can be restored. */
    public Duration campaigns() {
        return campaigns;
    }

    /** How long a picture deleted from the image library can be restored. */
    public Duration library() {
        return library;
    }
}
