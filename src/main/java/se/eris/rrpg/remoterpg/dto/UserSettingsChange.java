package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * The signed-in user's own settings as they save them (see {@code UserSettings}): {@code newCampaignTools} names the
 * tools of the board their new campaigns start with (names of no tool left out; null to go back to the first defaults).
 */
public record UserSettingsChange(@ShortList(max = 32, maxLength = 32, nulls = true) List<String> newCampaignTools) {
}
