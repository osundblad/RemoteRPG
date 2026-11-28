package se.eris.rrpg.remoterpg.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.domain.CombatEntry;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.fog.FogContext;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The fight on a map as a client gets it: what it is doing ({@code stage}), whose turn it is ({@code current}, an
 * entry's id; null while gathering and between rounds) and the entries in the order they act. The round is the map's
 * turn. The game master gets all of it; the players what {@link #forPlayers} leaves them.
 * <p>
 * {@code npcValuesGmOnly} is never sent: it tells {@link #forPlayers} whether the NPCs' values are left out.
 */
public record CombatDto(Combat.Stage stage, UUID current, List<Entry> entries,
                        @JsonIgnore boolean npcValuesGmOnly) {

    /**
     * An entry: its PC/NPC tokens ({@code tokenIds}, none for a free entry with its own {@code label}), its value
     * (null while there is none, or when it is kept from the players: then {@code valueHidden}), and what it has done
     * this round. {@code problem} says why its value could not be rolled. {@code seen} is never sent: what
     * {@link #forPlayers} needs to know of its tokens.
     */
    public record Entry(UUID id, List<UUID> tokenIds, String label, Integer value, boolean valueHidden,
                        boolean acted, boolean passed, boolean held, boolean surprised, boolean hidden,
                        String problem, @JsonIgnore List<Seen> seen) {
    }

    /** What the players' view of a fight needs to know of a token in it. */
    public record Seen(UUID id, TokenType type, boolean revealed, double x, double y) {

        static Seen of(TokenDto token) {
            return new Seen(token.id(), token.type(), token.revealed(), token.x(), token.y());
        }
    }

    /**
     * The fight as the game master sees it, with the tokens on its map by id; ids of tokens no longer there are left
     * out, and so are entries left with none.
     */
    public static CombatDto of(Combat combat, Map<UUID, TokenDto> tokens, boolean npcValuesGmOnly) {
        List<Entry> entries = new ArrayList<>(combat.getEntries().size());
        for (CombatEntry e : combat.getEntries()) {
            List<Seen> seen = e.getTokens().stream().filter(tokens::containsKey).map(id -> Seen.of(tokens.get(id)))
                    .toList();
            if (!e.isFree() && seen.isEmpty()) {
                continue;
            }
            entries.add(new Entry(e.getId(), seen.stream().map(Seen::id).toList(), e.getLabel(), e.getValue(), false,
                    e.isActed(), e.isPassed(), e.isHeld(), e.isSurprised(), e.isHidden(), e.getProblem(), seen));
        }
        UUID current = entries.stream().anyMatch(e -> e.id().equals(combat.getCurrent())) ? combat.getCurrent() : null;
        return new CombatDto(combat.getStage(), current, List.copyOf(entries), npcValuesGmOnly);
    }

    /**
     * The fight as the players may know it, who see what {@code known} lets them see. They do not get hidden free
     * entries, nor NPCs not revealed to them: an entry left with no token they know of is left out, and so it is not
     * anybody's turn for them while it is that entry's (the GM's turn). The value of an entry of NPCs only is left out
     * when the NPCs' values are the GM's, or none of its NPCs is in view; and so is the problem with it.
     */
    public CombatDto forPlayers(FogContext known) {
        List<Entry> shown = new ArrayList<>(entries.size());
        for (Entry e : entries) {
            if (e.tokenIds().isEmpty()) {
                if (!e.hidden()) {
                    shown.add(e);
                }
                continue;
            }
            List<Seen> knownTokens = e.seen().stream().filter(t -> t.type() == TokenType.PC || t.revealed()).toList();
            if (knownTokens.isEmpty()) {
                continue;
            }
            boolean pc = e.seen().stream().anyMatch(t -> t.type() == TokenType.PC);
            boolean inView = knownTokens.stream().anyMatch(t -> known.tokenVisible(t.type(), t.revealed(), t.x(),
                    t.y()));
            boolean valueShown = pc || (!npcValuesGmOnly && inView);
            shown.add(new Entry(e.id(), knownTokens.stream().map(Seen::id).toList(), null,
                    valueShown ? e.value() : null, !valueShown && e.value() != null, e.acted(), e.passed(), e.held(),
                    e.surprised(), false, pc ? e.problem() : null, knownTokens));
        }
        UUID shownCurrent = shown.stream().anyMatch(e -> e.id().equals(current)) ? current : null;
        return new CombatDto(stage, shownCurrent, List.copyOf(shown), npcValuesGmOnly);
    }
}
