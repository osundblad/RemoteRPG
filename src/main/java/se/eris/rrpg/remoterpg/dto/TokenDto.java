package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;

import java.util.List;
import java.util.UUID;
import java.util.function.Predicate;

/**
 * {@code description} is its character's Markdown description, shown to everybody who can see the token. {@code characterId} is shared by a token and its copies on other maps; null for players. {@code rotation} is the way
 * the token faces, clockwise in degrees. {@code acted} tells whether it has acted in the map's current turn, {@code states} which campaign states it is in.
 * {@code wounds} are the hit locations (or Total HP) of its character that are hurt, while hit points are tracked.
 * {@code weapons} are the weapons its character has on. {@code darkSight} is how far it sees in the dark, in squares, and
 * {@code light} the light it carries, null for none. {@code size} is how many squares across it is (see TokenSize),
 * {@code elevation} how high it is above the ground in squares (below it when negative).
 * {@code resources} are how much its character has of the campaign's resources that everybody sees, for a PC (none
 * for an NPC).
 */
public record TokenDto(UUID id, TokenType type, String label, String description, double x, double y, String color,
                       UUID ownerParticipantId, UUID imageId, int visionRadius, boolean revealed, UUID characterId,
                       double rotation, boolean acted, List<TokenStateDto> states, List<WoundDto> wounds,
                       List<WeaponDto> weapons, int darkSight, Light light, double size,
                       List<ResourceDto> resources, int elevation) {

    /** The token with its character's description (null: none), which tokens do not keep (see TokenCache). */
    public static TokenDto from(Token t, String description) {
        return from(t, description, List.of());
    }

    /**
     * The token with its character's description (null: none) and the resources everybody sees, which tokens do not
     * keep (see TokenCache).
     */
    public static @NonNull TokenDto from(Token t, @Nullable String description, List<ResourceDto> resources) {
        description = description == null ? "" : description;
        return new TokenDto(t.getId(), t.getType(), t.getLabel(), description, t.getX(), t.getY(), t.getColor(),
                t.getOwnerParticipantId(), t.getImageId(), t.getVisionRadius(), t.isRevealed(), t.getCharacterId(),
                t.getRotation(), t.isActed(), t.getStates().stream().map(TokenStateDto::from).toList(),
                t.getWounds().stream().map(WoundDto::from).toList(),
                t.getWeapons().stream().map(WeaponDto::from).toList(), t.getDarkSight(), t.getLight(), t.getSize(),
                List.copyOf(resources), t.getElevation());
    }

    /**
     * The same token without what is for the GM only: its character id, which would tell the players which tokens on
     * other maps are the same character, the HP numbers of its wounds and the durability of its weapons, and, if
     * {@code hideStateTurns}, how many turns its states have left; if not, whose turns they count on when it is not an
     * entry of the fight the players know of ({@code knownEntry}, asked with its id). If {@code hideTime}, its light is
     * without the in-game time too (see {@link Light#withoutTime}).
     */
    public @NonNull TokenDto redacted(boolean hideStateTurns, boolean hideTime, Predicate<UUID> knownEntry) {
        List<TokenStateDto> shown = states.stream().map(s -> hideStateTurns
                ? new TokenStateDto(s.stateId(), null, null)
                : s.turnOf() == null || knownEntry.test(s.turnOf()) ? s
                : new TokenStateDto(s.stateId(), s.turnsLeft(), null)).toList();
        return new TokenDto(id, type, label, description, x, y, color, ownerParticipantId, imageId, visionRadius,
                revealed, null, rotation, acted, shown, wounds.stream().map(WoundDto::redacted).toList(),
                weapons.stream().map(WeaponDto::redacted).toList(), darkSight,
                light == null || !hideTime ? light : light.withoutTime(), size, resources, elevation);
    }

    /** The token at another place and angle, as relayed during a drag or turn. */
    public @NonNull TokenDto placed(double x, double y, double rotation) {
        return new TokenDto(id, type, label, description, x, y, color, ownerParticipantId, imageId, visionRadius,
                revealed, characterId, rotation, acted, states, wounds, weapons, darkSight, light, size, resources,
                elevation);
    }
}
