package se.eris.rrpg.remoterpg.domain;

/** Where a signed-in user stands (see AccessControl.md). */
public enum UserStatus {
    /** Signed in, waiting for an admin: may play in campaigns, but not create them. */
    PENDING,
    /** Approved by an admin: may create campaigns and own table projects. */
    APPROVED,
    /** Blocked by an admin: may not sign in, and is signed out at once. */
    BLOCKED
}
