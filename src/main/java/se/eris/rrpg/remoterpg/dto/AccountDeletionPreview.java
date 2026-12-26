package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.List;

/**
 * What deleting an account takes with it, for the dialog that asks to confirm it.
 *
 * @param displayName      the user's name, typed to confirm
 * @param ownedCampaigns   the campaigns they own that nobody else is in: deleted with everything in them, for good
 * @param sharedCampaigns  those they own that others are in too, of which must be chosen whether they go
 *                         ({@link SharedCampaigns})
 * @param trashedCampaigns those of theirs in the trash, which can no longer be restored then
 * @param otherCampaigns   the other campaigns they are in: they leave them; their characters stay, the GMs'
 * @param tableProjects    their table projects, deleted
 */
public record AccountDeletionPreview(String displayName, List<String> ownedCampaigns, List<Shared> sharedCampaigns,
                                     List<String> trashedCampaigns, List<String> otherCampaigns,
                                     List<String> tableProjects) {

    /**
     * A campaign of the user's that others are in.
     *
     * @param players     how many players it has, without the user
     * @param gameMasters the names of its other game masters; without any, nobody can run it when it is left
     * @param offeredTo   the game master it is offered to, who has not answered yet; null for nobody, and when
     *                    the preview is not the user's own: only the two of them are told of an offer
     */
    public record Shared(String name, int players, List<String> gameMasters, @Nullable String offeredTo) {
    }
}
