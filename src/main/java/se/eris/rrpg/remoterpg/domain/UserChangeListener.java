package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.PrePersist;
import jakarta.persistence.PreRemove;
import jakarta.persistence.PreUpdate;
import se.eris.rrpg.remoterpg.service.UserChanges;

/**
 * Tells {@link UserChanges} of every user and way to sign in that is about to be inserted, updated or deleted, before
 * its statement is sent: the entity listener of {@link AppUser} and {@link UserIdentity}. Hibernate has Spring make
 * it, with the server's one {@link UserChanges}; it has no other constructor, so it cannot be made without.
 */
public class UserChangeListener {

    private final UserChanges changes;

    public UserChangeListener(UserChanges changes) {
        this.changes = changes;
    }

    @PrePersist
    @PreUpdate
    @PreRemove
    void changing(Object userOrWayToSignIn) {
        switch (userOrWayToSignIn) {
            case AppUser user -> changes.changing(user.getId());
            case UserIdentity way -> changes.changingWay(way.getId(), way.getUserId());
            default -> changes.changing();
        }
    }
}
