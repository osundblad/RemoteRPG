package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** A random table of a {@link GeneratorProject}, kept as the JSON of the magic-item table format. */
@Entity
@Table(name = "generator_table")
@Getter
@Setter
@NoArgsConstructor
public class GeneratorTable {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID projectId;

    /** Unique in the project; other tables roll it with {@code [name]}. */
    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String content;

    @Column(nullable = false)
    private Instant updatedAt;

    public GeneratorTable(UUID projectId, String name, String content) {
        this.id = UUID.randomUUID();
        this.projectId = projectId;
        this.name = name;
        this.content = content;
        this.updatedAt = Instant.now();
    }
}
