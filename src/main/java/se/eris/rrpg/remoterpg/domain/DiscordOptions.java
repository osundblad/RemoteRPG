package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * What the campaign posts in its Discord channel once one is connected (see {@code service.CampaignDiscord}), besides
 * the session's start, which the GM posts with a button. Kept with the campaign's other rules
 * ({@link CampaignRules#discord()}), but not in the Game System file nor the campaign file: they are this campaign's,
 * as its channel is. An option that is missing gets its default here, so none is ever null.
 *
 * @param handouts  a handout the GM opens for all the players is told of, by its title (default true)
 * @param turnPings in a fight, a player whose PC's turn it is while they are away from the board is pinged (default
 *                  true)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record DiscordOptions(Boolean handouts, Boolean turnPings) {

    /** Both on. */
    public static final DiscordOptions DEFAULT = new DiscordOptions(null, null);

    public DiscordOptions {
        handouts = handouts == null || handouts;
        turnPings = turnPings == null || turnPings;
    }
}
