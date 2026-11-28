package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.UUID;

/**
 * GM: the entries a fight starts with, or that join it. Each is the PC/NPC tokens of the map that share a value and
 * their turn ({@code tokenIds}: usually one), or a free entry with none and a {@code label}, such as "Lair actions",
 * which the players do not see while it is {@code hidden}. A {@code value} given is the entry's (a free entry's
 * usually is); without one it is rolled or typed. {@code surprised} entries are surprised as the fight starts.
 */
public record CombatEntriesCommand(List<NewEntry> entries) {

    public record NewEntry(List<UUID> tokenIds, String label, Integer value, Boolean surprised, Boolean hidden) {

        public boolean isSurprised() {
            return Boolean.TRUE.equals(surprised);
        }

        public boolean isHidden() {
            return Boolean.TRUE.equals(hidden);
        }
    }
}
