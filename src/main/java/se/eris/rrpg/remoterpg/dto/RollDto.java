package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonInclude;
import se.eris.rrpg.remoterpg.dice.DiceNotation;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

/**
 * A roll in the campaign's dice log: who rolled ({@code name} as shown when they rolled), what they wrote, and in
 * {@code results} every die of each separate roll with its total: one result for {@code 2d6+1}, three for
 * {@code d20 d20 d6+1}. A {@code hidden} roll is seen only by the game master and the roller, or by the game master
 * alone (see {@link #gmsOwn}). A roll for all PCs has
 * the results for each PC in {@code pcs}, sorted by name, and no results of its own. A {@code preview} roll was made by
 * a game master in the player view: it is hidden too, and game masters see it even while they look as the players.
 * {@code label} says what the roll is for, e.g. "Hit location of Orc"; null for an ordinary roll. A roll made from a
 * PC/NPC's sheet has its token's id as {@code tokenId}, and its name as {@code name}; null for any other roll.
 * {@code at} is to the microsecond, as the database keeps it, so a roll read back from it is the same.
 * {@code note} makes it a line that is no roll, such as "Vasana · Bennies 2 → 3" or "Long rest: Brom, Vasana" (null
 * for a roll), with nothing in {@code notation} and {@code results}; {@code undone} strikes such a line through, once
 * what it says was taken back.
 */
public record RollDto(UUID id, UUID participantId, String name, String notation,
                      List<DiceNotation.RolledRoll> results, boolean hidden, Instant at, List<PcRoll> pcs,
                      boolean preview, String label, @JsonInclude(JsonInclude.Include.NON_NULL) UUID tokenId,
                      @JsonInclude(JsonInclude.Include.NON_NULL) String note,
                      @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean undone) {

    public RollDto {
        at = at == null ? null : at.truncatedTo(ChronoUnit.MICROS);
    }

    /** A roll, made from a sheet when it has a {@code tokenId}. */
    public RollDto(UUID id, UUID participantId, String name, String notation, List<DiceNotation.RolledRoll> results,
                   boolean hidden, Instant at, List<PcRoll> pcs, boolean preview, String label, UUID tokenId) {
        this(id, participantId, name, notation, results, hidden, at, pcs, preview, label, tokenId, null, false);
    }

    /** A roll not made from a sheet. */
    public RollDto(UUID id, UUID participantId, String name, String notation, List<DiceNotation.RolledRoll> results,
                   boolean hidden, Instant at, List<PcRoll> pcs, boolean preview, String label) {
        this(id, participantId, name, notation, results, hidden, at, pcs, preview, label, null, null, false);
    }

    /**
     * Whether a hidden roll is the game master's alone, whoever is named as its roller: one for the PCs/NPCs in
     * {@code pcs}, such as the NPCs' initiative, which a player's Next rolls when it starts a round. A line that is no
     * roll, and a roll made in the player view, are not.
     */
    @JsonIgnore
    public boolean gmsOwn() {
        return hidden && !preview && note == null && pcs != null && !pcs.isEmpty();
    }

    /** The dice rolled for one PC: its token, its name on the map and its results. */
    public record PcRoll(UUID tokenId, String name, List<DiceNotation.RolledRoll> results) {
    }
}
