package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.service.Limits;
import se.eris.rrpg.remoterpg.service.TrashTimes;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * The limits the app's pages know of (see {@link Limits}), for everybody, signed in or not: the home page's fields for
 * joining a campaign have them too, and they are no secret, as the app's source is public.
 */
@RestController
public class LimitsController {

    /** What the trash times are told as: how many days what was deleted can be restored. */
    static final String CAMPAIGN_TRASH_DAYS = "campaignTrashDays";
    static final String LIBRARY_TRASH_DAYS = "libraryTrashDays";

    private final Limits limits;
    private final TrashTimes trash;

    public LimitsController(Limits limits, TrashTimes trash) {
        this.trash = trash;
        this.limits = limits;
    }

    /** Each limit's value by its key, such as {@code "tokensPerMap": 500}, and the days in the trash. */
    @GetMapping("/api/limits")
    public @NonNull Map<String, Long> limits() {
        Map<String, Long> told = new LinkedHashMap<>(limits.byKey());
        told.put(CAMPAIGN_TRASH_DAYS, trash.campaigns().toDays());
        told.put(LIBRARY_TRASH_DAYS, trash.library().toDays());
        return told;
    }
}
