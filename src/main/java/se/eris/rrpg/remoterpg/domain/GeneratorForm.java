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

/** A form of a {@link GeneratorProject}: text whose roll tags are filled in when it is rolled. */
@Entity
@Table(name = "generator_form")
@Getter
@Setter
@NoArgsConstructor
public class GeneratorForm extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID projectId;

    /** Unique in the project, with the extension that says what kind of text it is, e.g. {@code orc.yaml}. */
    @Column(nullable = false)
    private String name;

    @Column(nullable = false)
    private String content;

    @Column(nullable = false)
    private Instant updatedAt;

    public GeneratorForm(UUID projectId, String name, String content) {
        this.id = UUID.randomUUID();
        this.projectId = projectId;
        this.name = name;
        this.content = content;
        this.updatedAt = Instant.now();
    }
}
