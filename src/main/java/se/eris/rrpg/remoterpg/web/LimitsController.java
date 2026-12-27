package se.eris.rrpg.remoterpg.web;

import org.jspecify.annotations.NonNull;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import se.eris.rrpg.remoterpg.service.Limits;

import java.util.Map;

/**
 * The limits the app's pages know of (see {@link Limits}), for everybody, signed in or not: the home page's fields for
 * joining a campaign have them too, and they are no secret, as the app's source is public.
 */
@RestController
public class LimitsController {

    private final Limits limits;

    public LimitsController(Limits limits) {
        this.limits = limits;
    }

    /** Each limit's value by its key, such as {@code "tokensPerMap": 500}. */
    @GetMapping("/api/limits")
    public @NonNull Map<String, Long> limits() {
        return limits.byKey();
    }
}
