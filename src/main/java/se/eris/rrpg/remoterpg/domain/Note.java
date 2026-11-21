package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/**
 * A GM-authored note placed on a map, shown as a booklet. It stays hidden from players until the GM reveals it;
 * when revealed, players see the title and the player section (both markdown). The GM section is never sent to players.
 */
@Getter
@Setter
@NoArgsConstructor
public class Note {

    private UUID id;

    private UUID sessionId;

    private UUID mapId;

    private String title = "";

    /** Markdown shown to players (with the title) once the note is revealed. */
    private String playerText = "";

    /** Markdown for the GM only; never sent to players. */
    private String gmText = "";

    private double x;

    private double y;

    /** Whether the players can see this note yet. */
    private boolean revealed = false;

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
