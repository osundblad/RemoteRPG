package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.dice.DiceNotation;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A roll in the campaign's dice log: who rolled ({@code name} as shown when they rolled), what they wrote, every die
 * in its {@code parts}, and the {@code total}. A {@code hidden} roll is seen only by the game master and the roller.
 */
public record RollDto(UUID id, UUID participantId, String name, String notation,
                      List<DiceNotation.RolledPart> parts, int total, boolean hidden, Instant at) {
}
