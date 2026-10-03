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

/** A freehand line drawn by the GM. Points are stored as a flat "x,y,x,y,..." string. */
@Entity
@Table(name = "stroke")
@Getter
@Setter
@NoArgsConstructor
public class Stroke {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private String color;

    @Column(nullable = false)
    private double width;

    @Column(nullable = false, columnDefinition = "text")
    private String points;

    @Column(nullable = false)
    private Instant createdAt;

    public Stroke(UUID sessionId, String color, double width, String points) {
        this.id = UUID.randomUUID();
        this.sessionId = sessionId;
        this.color = color;
        this.width = width;
        this.points = points;
        this.createdAt = Instant.now();
    }
}
