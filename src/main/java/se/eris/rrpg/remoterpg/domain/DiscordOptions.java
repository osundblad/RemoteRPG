package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * What the campaign posts in its Discord channel once one is connected (see {@code service.CampaignDiscord}), besides
 * the session's start, which the GM posts with a button, and the sessions the GMs plan, move and cancel, which they
 * post or not as they save them. Kept with the campaign's other rules ({@link CampaignRules#discord()}), but not in the
 * Game System file nor the campaign file: they are this campaign's, as its channel is. An option that is missing gets
 * its default here, so none is ever null.
 *
 * @param handouts  a handout the GM opens for all the players is told of, by its title (default true)
 * @param turnPings in a fight, a player whose PC's turn it is while they are away from the board is pinged (default
 *                  true)
 * @param reminders when a planned session is called to mind before it starts (default the day before)
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record DiscordOptions(Boolean handouts, Boolean turnPings, SessionReminders reminders) {

    /** All on, with the reminder the day before. */
    public static final DiscordOptions DEFAULT = new DiscordOptions(null, null, null);

    public DiscordOptions {
        handouts = handouts == null || handouts;
        turnPings = turnPings == null || turnPings;
        reminders = reminders == null ? SessionReminders.DAY_BEFORE : reminders;
    }

    /** The options, with the reminders' default. */
    public DiscordOptions(Boolean handouts, Boolean turnPings) {
        this(handouts, turnPings, null);
    }

    /** When a planned session is called to mind in the campaign's Discord channel. */
    public enum SessionReminders {
        /** The day before, at the hour it starts. */
        DAY_BEFORE,
        /** Two hours before it starts. */
        TWO_HOURS,
        /** Both. */
        BOTH,
        /** Never. */
        NONE;

        /** Whether the day before is one of them. */
        public boolean dayBefore() {
            return this == DAY_BEFORE || this == BOTH;
        }

        /** Whether two hours before is one of them. */
        public boolean twoHours() {
            return this == TWO_HOURS || this == BOTH;
        }
    }
}
