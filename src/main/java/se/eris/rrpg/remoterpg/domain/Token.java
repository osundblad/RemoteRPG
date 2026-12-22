package se.eris.rrpg.remoterpg.domain;

import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Getter
@Setter
@NoArgsConstructor
public class Token {

    private UUID id;

    /** Shared by a token and its copies on other maps; a new token starts its own (its id). */
    private UUID characterId;

    private UUID sessionId;

    private UUID mapId;

    private TokenType type;

    private String label;

    /**
     * Its character's description when code that changes it, or makes the token, sets it here for the events it sends;
     * null otherwise, when {@code TokenCache} gives its character's. Never saved with the token: it is the character's,
     * kept on its {@link CharacterSheet}.
     */
    private @Nullable String description;

    private double x;

    private double y;

    /** The way the token faces: clockwise, in degrees from 0 (inclusive) to 360 (exclusive). */
    private double rotation;

    private String color;

    private UUID ownerParticipantId;

    private UUID imageId;

    /** How many squares across it is: ½, 1, 2, 3 or 4 (see {@link TokenSize}). */
    private double size = TokenSize.DEFAULT;

    /**
     * How high it is above the ground, in whole squares: flying, on a roof, levitating; below it when negative
     * (burrowing, under water, in a pit). 0 is on the ground. A copy on another map starts on the ground.
     */
    private int elevation;

    /** How far this token sees, in board grid cells; only PC tokens provide vision. */
    private int visionRadius;

    /** How far it sees in the dark, in squares, within its vision; on dark maps the rest must be lit to be seen. */
    private int darkSight;

    /** The light it carries; null for none. */
    private @Nullable Light light;

    /** Whether the players may know about this token. NPCs start hidden until the GM reveals them; PCs are always known. */
    private boolean revealed;

    /** Whether the token has acted in its map's current turn; cleared by a new turn. */
    private boolean acted;

    /** The campaign states it is in, in the order they were set. */
    private List<TokenState> states = new ArrayList<>();

    /** Which hit locations (or Total HP) of its character's sheet are hurt, in the campaign's order. */
    private List<TokenWound> wounds = new ArrayList<>();

    /** The weapons its character's sheet has on, in the sheet's order. */
    private List<TokenWeapon> weapons = new ArrayList<>();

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

    /** Whether moving or removing the token can change what the PCs see. */
    public boolean affectsVision() {
        return type == TokenType.PC || light != null;
    }

    /** Whether it is in any of the campaign states with these ids. */
    public boolean inAnyState(Set<UUID> stateIds) {
        return states.stream().anyMatch(s -> stateIds.contains(s.getStateId()));
    }
}
