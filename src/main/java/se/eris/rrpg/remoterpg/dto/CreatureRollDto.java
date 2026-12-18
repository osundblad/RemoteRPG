package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;

import java.util.List;

/**
 * One form text filled in as many times as asked: the filled-in texts ({@code rolls}), or what is wrong with the text
 * ({@code problem}, which the others of the same request do not share); the other is null.
 */
public record CreatureRollDto(List<String> rolls, String problem) {

    public static @NonNull CreatureRollDto rolled(List<String> rolls) {
        return new CreatureRollDto(rolls, null);
    }

    public static @NonNull CreatureRollDto failed(String problem) {
        return new CreatureRollDto(null, problem);
    }
}
