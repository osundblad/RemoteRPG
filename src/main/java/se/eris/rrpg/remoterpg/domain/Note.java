package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.util.UUID;

/**
 * A GM-authored note placed on a map, shown as a booklet. It stays hidden from players until the GM reveals it;
 * when revealed, players see the title and the player section (both markdown). The GM section is never sent to players.
 */
@Entity
// Only the columns that changed are written, so two changes at once to different fields (a player moving a token
// while the GM renames it) are both kept.
@DynamicUpdate
@Table(name = "note")
@Getter
@Setter
@NoArgsConstructor
public class Note extends NewEntity {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private UUID mapId;

    @Column(nullable = false)
    private String title = "";

    /** Markdown shown to players (with the title) once the note is revealed. */
    @Column(nullable = false, length = 10_000)
    private String playerText = "";

    /** Markdown for the GM only; never sent to players. */
    @Column(nullable = false, length = 10_000)
    private String gmText = "";

    @Column(nullable = false)
    private double x;

    @Column(nullable = false)
    private double y;

    /** Whether the players can see this note yet. */
    @Column(nullable = false)
    private boolean revealed = false;

    @Column(nullable = false)
    private Instant createdAt;

    public Note(UUID id, UUID sessionId, UUID mapId, String title, double x, double y) {
        this.id = id;
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.title = title;
        this.x = x;
        this.y = y;
        this.createdAt = Instant.now();
    }
}
