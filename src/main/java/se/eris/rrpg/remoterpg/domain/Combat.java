package se.eris.rrpg.remoterpg.domain;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * A fight on a map: who acts when ({@link #getEntries()}, in the order they act), and what is going on now. It is kept
 * as JSON with its map, so it is written in the transaction that changes it. The round is the map's turn counter
 * ({@link GameMap#getTurn()}), so the PCs' and NPCs' states count down with it as they do without a fight.
 * <p>
 * Whose turn it is ({@link #getCurrent()}) is an entry's id, never a place in the list: moving entries around never
 * changes it.
 */
@Getter
@Setter
@NoArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class Combat {

    /** What a fight is doing. */
    public enum Stage {
        /** The values are being rolled or typed; it is nobody's turn. */
        GATHERING,
        /** It is {@link #getCurrent()}'s turn. */
        RUNNING,
        /** Everybody has had their turn this round, and the next has not started yet. */
        ROUND_OVER
    }

    private Stage stage = Stage.GATHERING;

    /** The entry whose turn it is, while {@link Stage#RUNNING}; else null. */
    private @Nullable UUID current;

    /** The entries in the order they act. */
    private List<CombatEntry> entries = new ArrayList<>();

    /** The deck the values are drawn from, once a card has been drawn; null else. */
    private @Nullable CombatDeck deck;

    /** The entry with this id. */
    public Optional<CombatEntry> entry(@Nullable UUID id) {
        return id == null ? Optional.empty() : entries.stream().filter(e -> e.getId().equals(id)).findFirst();
    }

    /** The entry whose turn it is; none while gathering or between rounds. */
    @JsonIgnore
    public Optional<CombatEntry> currentEntry() {
        return entry(current);
    }

    /** The entry that has this token, its own rather than an extra turn; none when the token is not in the fight. */
    public Optional<CombatEntry> entryOf(UUID tokenId) {
        return entries.stream().filter(e -> !e.isExtra() && e.getTokens().contains(tokenId)).findFirst();
    }

    /** Every entry that has this token: its own and its extra turns. */
    public @NonNull List<CombatEntry> entriesOf(UUID tokenId) {
        return entries.stream().filter(e -> e.getTokens().contains(tokenId)).toList();
    }

    /** The extra turns of the entry. */
    public @NonNull List<CombatEntry> extrasOf(CombatEntry entry) {
        return entries.stream().filter(e -> entry.getId().equals(e.getExtraOf())).toList();
    }

    /** A copy that shares nothing with this one. */
    public Combat copy() {
        Combat copy = new Combat();
        copy.stage = stage;
        copy.current = current;
        copy.entries = new ArrayList<>(entries.stream().map(CombatEntry::copy).toList());
        copy.deck = deck == null ? null : deck.copy();
        return copy;
    }
}
