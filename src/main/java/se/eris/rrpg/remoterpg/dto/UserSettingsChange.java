package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * The signed-in user's own settings as they save them (see {@code UserSettings}): {@code newCampaignTools} names the
 * tools of the board their new campaigns start with (names of no tool left out; null to go back to the first defaults).
 */
public record UserSettingsChange(@Size(max = 32) List<@Size(max = 32) String> newCampaignTools) {
}
