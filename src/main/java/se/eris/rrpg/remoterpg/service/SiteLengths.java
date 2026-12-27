package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.TravelSite;

/** How long a site's name and texts are: they may stay so when less is taken than when they were written. */
record SiteLengths(int name, int playerText, int gmText) {

    /** Those of a site that is new. */
    static final SiteLengths NONE = new SiteLengths(0, 0, 0);

    static @NonNull SiteLengths of(TravelSite site) {
        return new SiteLengths(site.getName().length(), site.getPlayerText().length(), site.getGmText().length());
    }
}
