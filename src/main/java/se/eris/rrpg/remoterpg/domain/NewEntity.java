package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Transient;
import org.springframework.data.domain.Persistable;

import java.util.UUID;

/**
 * An entity that makes its own id when it is created, and tells Spring Data whether it is new: one made in the code
 * is, until it is saved; one loaded from the database is not. Without this, Spring Data sees an id already set and
 * takes every new entity for an existing one: each save then first looks the id up (an extra query per insert, and a
 * copy of an image's bytes), and a new entity with a taken id would overwrite that row rather than fail.
 */
@MappedSuperclass
public abstract class NewEntity implements Persistable<UUID> {

    /** Saved, or loaded: an existing row from then on. */
    @Transient
    private boolean stored;

    @Override
    public boolean isNew() {
        return !stored;
    }

    @PostPersist
    @PostLoad
    void markStored() {
        stored = true;
    }
}
