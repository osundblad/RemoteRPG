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

    /** GM option: when true players may move all PC token, regardless of ownership. */
    @Column(nullable = false)
    private boolean playersMoveAnyPc;

    /** GM option: when true players may add PC tokens, which are automatically assigned to them. */
    @Column(nullable = false)
    private boolean playersAddTokens;

    /** GM option: when true players may draw on the board and clear the players' drawings. */
    @Column(nullable = false)
    private boolean playersDraw;

    /** GM option: how thick (in world pixels) doors are drawn as rectangles. Campaign-wide. */
    @Column(nullable = false)
    private int doorThickness;

    @Column(nullable = false)
    private Instant createdAt;

    public GameSession(String name, String joinCode) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.joinCode = joinCode;
        this.playersMoveAnyPc = true;
        this.playersAddTokens = true;
        this.playersDraw = true;
        this.doorThickness = 16;
        this.createdAt = Instant.now();
    }
}
