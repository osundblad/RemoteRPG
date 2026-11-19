package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.DynamicUpdate;
import org.hibernate.annotations.Formula;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Entity
// Only the columns that changed are written, so two changes at once to different fields (a player moving a token
// while the GM renames it) are both kept.
@DynamicUpdate
@Table(name = "token")
@Getter
@Setter
@NoArgsConstructor
public class Token extends NewEntity {

    @Id
    private UUID id;

    /** Shared by a token and its copies on other maps; a new token starts its own (its id). */
    @Column(nullable = false)
    private UUID characterId;

    @Column(nullable = false)
    private UUID sessionId;

    @Column(nullable = false)
    private UUID mapId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private TokenType type;

    @Column(nullable = false)
    private String label;

    /**
     * Its character's description, read from the {@link CharacterSheet} (null without one); never saved with the token.
     * Code that changes the description, or makes a token, sets it here too, for the events it sends.
     */
    @Formula("(select cs.description from character_sheet cs where cs.character_id = character_id)")
    private String description;

    @Column(nullable = false)
    private double x;

    @Column(nullable = false)
    private double y;

    /** The way the token faces: clockwise, in degrees from 0 (inclusive) to 360 (exclusive). */
    @Column(nullable = false)
    private double rotation;

    @Column(nullable = false)
    private String color;

    private UUID ownerParticipantId;

    private UUID imageId;

    /** How far this token sees, in board grid cells; only PC tokens provide vision. */
    @Column(nullable = false)
    private int visionRadius;

    /** Whether the players may know about this token. NPCs start hidden until the GM reveals them; PCs are always known. */
    @Column(nullable = false)
    private boolean revealed;

    /** Whether the token has acted in its map's current turn; cleared by a new turn. */
    @Column(nullable = false)
    private boolean acted;

    /** The campaign states it is in, in the order they were set. */
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "token_state", joinColumns = @JoinColumn(name = "token_id"))
    private List<TokenState> states = new ArrayList<>();

    /** Which hit locations (or Total HP) of its character's sheet are hurt, in the campaign's order. */
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "token_wound", joinColumns = @JoinColumn(name = "token_id"))
    @OrderColumn(name = "sort_order")
    private List<TokenWound> wounds = new ArrayList<>();

    /** The weapons its character's sheet has on, in the sheet's order. */
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "token_weapon", joinColumns = @JoinColumn(name = "token_id"))
    @OrderColumn(name = "sort_order")
    private List<TokenWeapon> weapons = new ArrayList<>();

    @Column(nullable = false)
    private Instant createdAt;

    public Token(UUID sessionId, UUID mapId, TokenType type, String label, double x, double y, String color,
                 UUID ownerParticipantId, UUID imageId) {
        this.id = UUID.randomUUID();
        this.characterId = id;
        this.sessionId = sessionId;
        this.mapId = mapId;
        this.type = type;
        this.label = label;
        this.x = x;
        this.y = y;
        this.color = color;
        this.ownerParticipantId = ownerParticipantId;
        this.imageId = imageId;
        this.revealed = type == TokenType.PC;
        this.createdAt = Instant.now();
    }
}
