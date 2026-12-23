package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/**
 * What deleting an account takes with it, for the dialog that asks to confirm it: the user's display name (typed to
 * confirm), the campaigns they own (deleted with everything in them, for good), those of them already in the trash (which
 * can no longer be restored then), the other campaigns they are in (they leave them; their characters stay, the GMs'),
 * and their table projects (deleted).
 */
public record AccountDeletionPreview(String displayName, List<String> ownedCampaigns, List<String> trashedCampaigns,
                                     List<String> otherCampaigns, List<String> tableProjects) {
}
