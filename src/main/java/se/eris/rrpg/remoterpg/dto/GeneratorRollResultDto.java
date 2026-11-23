package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.Map;

/** A roll of a table: its text, the attributes collected along the way, and the forms that its rows had filled in. */
public record GeneratorRollResultDto(String result, Map<String, List<String>> attributes,
                                     List<GeneratorMadeDto> made) {
}
