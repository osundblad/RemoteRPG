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

/** Persisted fog bitmaps of a map, kept apart from the session row so they are only loaded when needed. */
@Entity
@Table(name = "fog_state")
@Getter
@Setter
@NoArgsConstructor
public class FogState {

    @Id
    private UUID mapId;

    @Column(nullable = false)
    private byte[] visible;

    @Column(nullable = false)
    private byte[] explored;

    @Column(nullable = false)
    private Instant updatedAt;

    public FogState(UUID mapId, byte[] visible, byte[] explored) {
        this.mapId = mapId;
        this.visible = visible;
        this.explored = explored;
        this.updatedAt = Instant.now();
    }
}
