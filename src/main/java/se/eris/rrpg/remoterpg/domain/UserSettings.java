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
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record UserSettings(@Nullable Set<BoardTool> newCampaignTools) {

    /** A user who has chosen nothing. */
    public static final UserSettings NONE = new UserSettings(null);

    public UserSettings {
        newCampaignTools = newCampaignTools == null ? null : BoardTool.setOf(newCampaignTools, BoardTool.ALL);
    }

    /** The tools a campaign the user creates starts with. */
    public Set<BoardTool> toolsForNewCampaigns() {
        return newCampaignTools == null ? BoardTool.FIRST_DEFAULTS : newCampaignTools;
    }
}
