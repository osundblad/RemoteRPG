package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;

import java.util.ArrayList;
import java.util.List;

/**
 * The deck of a fight whose values are drawn from cards ({@link InitiativeRules.ValueFrom#CARDS}): which deck it is
 * and the cards still in it. The others are held by the fight's entries ({@link CombatEntry#getCard()}) or have been
 * dealt and put aside; those go back in when the deck is shuffled.
 */
@Getter
@Setter
@NoArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class CombatDeck {

    /** Which deck it is; when the rules come to name another, a new one of that is taken. */
    private InitiativeRules.Deck kind;

    /** The cards still to be drawn, in no particular order: a draw takes one at random. */
    private List<Integer> left = new ArrayList<>();

    /** A deck of this kind holding these cards. */
    public CombatDeck(InitiativeRules.Deck kind, List<Integer> left) {
        this.kind = kind;
        this.left = new ArrayList<>(left);
    }

    /** A copy that shares nothing with this one. */
    public @NonNull CombatDeck copy() {
        return new CombatDeck(kind, left);
    }
}
