package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.jspecify.annotations.Nullable;

import java.util.Set;

/**
 * A signed-in user's own settings that follow them to every device, kept as JSON with their account (a guest keeps
 * theirs in the browser). Deleting the account deletes them.
 *
 * @param newCampaignTools the tools a campaign the user creates starts with; null while they have chosen none, when a
 *                         new campaign gets {@link BoardTool#FIRST_DEFAULTS}. Each campaign keeps its own set after.
 * @param outageMessages   whether the user, while they are an admin, is told on Telegram when the server cannot use its
 *                         database; null while they have not chosen, when they are
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record UserSettings(@Nullable Set<BoardTool> newCampaignTools, @Nullable Boolean outageMessages) {

    /** A user who has chosen nothing. */
    public static final UserSettings NONE = new UserSettings(null, null);

    public UserSettings {
        newCampaignTools = newCampaignTools == null ? null : BoardTool.setOf(newCampaignTools, BoardTool.WHEN_UNSAID);
    }

    /** These settings with other tools for new campaigns. */
    public UserSettings withNewCampaignTools(@Nullable Set<BoardTool> tools) {
        return new UserSettings(tools, outageMessages);
    }

    /** These settings with the messages about the database wanted or not. */
    public UserSettings withOutageMessages(boolean wanted) {
        return new UserSettings(newCampaignTools, wanted);
    }

    /** Whether the user, while they are an admin, is told when the server cannot use its database. */
    public boolean wantsOutageMessages() {
        return outageMessages == null || outageMessages;
    }

    /** The tools a campaign the user creates starts with. */
    public Set<BoardTool> toolsForNewCampaigns() {
        return newCampaignTools == null ? BoardTool.FIRST_DEFAULTS : newCampaignTools;
    }
}
