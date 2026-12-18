package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * A map's background design: what the background generator made its picture from, kept as the page's own JSON so the
 * GM can open it again; one for each map at the most, gone with the map.
 */
@Entity
@Table(name = "background_design")
@Getter
@Setter
@NoArgsConstructor
public class BackgroundDesign {

    /** The map it is the design of. */
    @Id
    private UUID mapId;

    /** The picture last made from it; null when not known. */
    private @Nullable UUID imageId;

    /** The design, as JSON. */
    @Column(nullable = false)
    private String design;

    @Column(nullable = false)
    private Instant updatedAt;

    public BackgroundDesign(UUID mapId) {
        this.mapId = mapId;
    }
}
