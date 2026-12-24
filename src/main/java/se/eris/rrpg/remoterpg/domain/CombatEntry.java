package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * One place in a fight's order: usually one PC or NPC, several that share a value and their turn (Orc 1 to 5), or a
 * free entry with none, such as "Lair actions".
 */
@Getter
@Setter
@NoArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class CombatEntry {

    private UUID id;

    /** The PC/NPC tokens whose turn this is; none for a free entry. */
    private List<UUID> tokens = new ArrayList<>();

    /** A free entry's name; null for the entry of tokens, which go by their own names. */
    private @Nullable String label;

    /** The initiative value; null while it is still to be rolled, drawn or typed. */
    private @Nullable Integer value;

    /** The card it holds, when the values are drawn from cards (its value is the card's); else null. */
    private @Nullable Integer card;

    /**
     * The entry whose extra turn this is, for a PC/NPC with more than one turn a round; null for the PC/NPC's own
     * entry. An extra turn has the same PCs/NPCs as its own entry, and a value of its own.
     */
    private @Nullable UUID extraOf;

    /** The results of the rules' tie-breakers, worked out when the value came, so a reload changes nothing. */
    private List<Double> ties = new ArrayList<>();

    /** A random number for the rule "roll again", drawn when the value came. */
    private int tieRoll;

    /** Has had its turn this round. */
    private boolean acted;

    /** Was passed over this round without a turn: all its PCs/NPCs were in a state that keeps them from acting. */
    private boolean passed;

    /** Holds its action: its turn came, and it acts later this round, when it chooses. */
    private boolean held;

    /** Has waited this round: swapped its value with one still to act, which took its turn. */
    private boolean waited;

    /** Keeps its card for the next round rather than drawing (Dragonbane's Veteran). */
    private boolean keepCard;

    /** Its turn has started this round, and the states that count down as it starts have. */
    private boolean started;

    /** Its turn has ended this round (it acted, or was passed over), and the states that count down then have. */
    private boolean ended;

    /** Was surprised when the fight started. */
    private boolean surprised;

    /** A free entry the players do not see; an entry of tokens is seen as its tokens are. */
    private boolean hidden;

    /** Why the value could not be rolled (the GM types it then); null when nothing went wrong. */
    private @Nullable String problem;

    /** A new entry of these tokens (none for a free entry). */
    public CombatEntry(List<UUID> tokens, @Nullable String label) {
        this.id = UUID.randomUUID();
        this.tokens = new ArrayList<>(tokens);
        this.label = label;
    }

    /** Whether this is a free entry, of no PC/NPC. */
    @JsonIgnore
    public boolean isFree() {
        return tokens.isEmpty();
    }

    /** Whether this is an extra turn of another entry's PCs/NPCs. */
    @JsonIgnore
    public boolean isExtra() {
        return extraOf != null;
    }

    /** Whether it is done this round: it has had its turn, or was passed over. */
    @JsonIgnore
    public boolean isDone() {
        return acted || passed;
    }

    /** Whether it is still to have its turn this round: not acted, held or passed over. */
    @JsonIgnore
    public boolean isWaiting() {
        return !acted && !held && !passed;
    }

    /** Forgets its value and what came with it, for a new one; its card, if any, is let go. */
    public void clearValue() {
        value = null;
        card = null;
        ties = new ArrayList<>();
        tieRoll = 0;
        problem = null;
    }

    /** A copy that shares nothing with this one. */
    public CombatEntry copy() {
        CombatEntry copy = new CombatEntry();
        copy.id = id;
        copy.tokens = new ArrayList<>(tokens);
        copy.label = label;
        copy.value = value;
        copy.card = card;
        copy.extraOf = extraOf;
        copy.ties = new ArrayList<>(ties);
        copy.tieRoll = tieRoll;
        copy.acted = acted;
        copy.passed = passed;
        copy.held = held;
        copy.waited = waited;
        copy.keepCard = keepCard;
        copy.started = started;
        copy.ended = ended;
        copy.surprised = surprised;
        copy.hidden = hidden;
        copy.problem = problem;
        return copy;
    }
}
