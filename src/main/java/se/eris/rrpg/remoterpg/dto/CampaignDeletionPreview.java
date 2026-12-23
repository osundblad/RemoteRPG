package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.List;

/**
 * What deleting a campaign takes with it, for the dialog that asks to confirm it.
 *
 * @param name        the campaign's name
 * @param others      everybody in it but the one asking, in the order they joined: they lose it too
 * @param nextSession when its next planned session starts, which goes with it; null for none
 */
public record CampaignDeletionPreview(String name, List<Member> others, Instant nextSession) {

    /** Somebody in the campaign, and whether they are on its board now, as the others in it see them. */
    public record Member(String name, boolean onBoard) {
    }
}
