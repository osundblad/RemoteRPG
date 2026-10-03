package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "token")
@Getter
@Setter
@NoArgsConstructor
public class Token {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private UUID mapId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private TokenType type;

    @Column(nullable = false)
    private String label;

    /** Free text about the token; GM only, never sent to players. */
    @Column(nullable = false)
    private String description = "";

    @Column(nullable = false)
    private double x;

    @Column(nullable = false)
    private double y;

    @Column(nullable = false)
    private String color;

    private UUID ownerParticipantId;

    private UUID imageId;

    /** How far this token sees, in board grid cells; only PC tokens provide vision. */
    @Column(nullable = false)
    private int visionRadius = 6;

    @Column(nullable = false)
    private Instant createdAt;

    public Token(UUID sessionId, UUID mapId, TokenType type, String label, double x, double y, String color,
                 UUID ownerParticipantId, UUID imageId) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.type = type;
        this.label = label;
        this.x = x;
        this.y = y;
        this.color = color;
        this.ownerParticipantId = ownerParticipantId;
        this.imageId = imageId;
        this.createdAt = Instant.now();
    }
}
