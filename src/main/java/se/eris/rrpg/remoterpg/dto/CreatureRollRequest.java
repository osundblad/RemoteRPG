package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** Form texts to fill in, each {@code times} times (1 by default): the NPCs to add, or samples of the library. */
public record CreatureRollRequest(List<String> forms, Integer times) {
}
