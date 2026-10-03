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

@Entity
@Table(name = "image")
@Getter
@Setter
@NoArgsConstructor
public class StoredImage {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String contentType;

    @Column(nullable = false)
    private byte[] data;

    @Column(nullable = false)
    private Instant createdAt;

    public StoredImage(UUID sessionId, String contentType, byte[] data) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.contentType = contentType;
        this.data = data;
        this.createdAt = Instant.now();
    }
}
