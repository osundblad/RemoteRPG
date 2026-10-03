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
@Table(name = "game_session")
@Getter
@Setter
@NoArgsConstructor
public class GameSession {

    @Id
    private UUID id;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false, unique = true)
    private String joinCode;

    private UUID mapImageId;

    /** GM option: when true players may move all PC token, regardless of ownership. */
    @Column(nullable = false)
    private boolean playersMoveAnyPc;

    /** GM option: when true players may add PC tokens, which are automatically assigned to them. */
    @Column(nullable = false)
    private boolean playersAddTokens;

    /** GM option: when true players may draw on the board and clear the players' drawings. */
    @Column(nullable = false)
    private boolean playersDraw;

    /** Board size in pixels, as reported by the GM's client when the map is set. Fog bitmaps cover this area. */
    @Column(nullable = false)
    private int worldWidth = 2100;

    @Column(nullable = false)
    private int worldHeight = 1400;

    /** GM option: hide unexplored areas, and NPC tokens and drawings the PCs cannot see, from the players. */
    @Column(nullable = false)
    private boolean fogEnabled;

    /** GM option: recalculate the field of vision and explored areas whenever the PCs or walls change. */
    @Column(nullable = false)
    private boolean autoRecalculateFog;

    @Column(nullable = false)
    private Instant createdAt;

    public GameSession(String name, String joinCode) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.joinCode = joinCode;
        this.createdAt = Instant.now();
    }
}
