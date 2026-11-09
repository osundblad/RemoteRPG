package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.Map;

public record GeneratorRollResultDto(String result, Map<String, List<String>> attributes) {
}
