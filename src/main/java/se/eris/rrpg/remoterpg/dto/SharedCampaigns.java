package se.eris.rrpg.remoterpg.dto;

/**
 * What whoever deletes an account chooses for the campaigns the user owns that others are in too, all of them alike.
 */
public enum SharedCampaigns {
    /** They stay with those in them, without an owner, until an admin gives them to somebody or deletes them. */
    LEAVE,
    /** They are deleted for everybody, at once and for good. */
    DELETE
}
