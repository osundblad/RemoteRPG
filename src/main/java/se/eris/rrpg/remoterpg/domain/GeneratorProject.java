package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;

import java.time.Instant;
import java.util.UUID;

/**
 * A game master's collection of random tables, apart from any campaign. Owned by a signed-in user's email; when
 * public, every game master may roll and download its tables, but only the owner changes them.
 */
@Entity
@Table(name = "generator_project")
@Getter
@Setter
@NoArgsConstructor
public class GeneratorProject extends NewEntity {

    @Id
    @Setter(AccessLevel.NONE)
    private @NonNull UUID id;

    /** Who owns it: "user:" and the user's id, or {@value se.eris.rrpg.remoterpg.security.GeneratorOwner#LOCAL}. */
    @Column(nullable = false)
    private String owner;

    /** The owner's display name when they last changed the project, shown to other game masters. */
    @Column(nullable = false)
    private String ownerName;

    /** Unique among the owner's projects. */
    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String description = "";

    @Column(name = "is_public", nullable = false)
    private boolean publicProject;

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;

    public GeneratorProject(String owner, String ownerName, String name) {
        this.id = UUID.randomUUID();
        this.owner = owner;
        this.ownerName = ownerName;
        this.name = name;
        this.createdAt = Instant.now();
        this.updatedAt = createdAt;
    }
}
