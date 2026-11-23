package se.eris.rrpg.remoterpg.dto;

/**
 * A variable a table reads when it is rolled. {@code required}: no roll works without it; {@code text}: it is
 * compared with texts, so a value is written in quotes.
 */
public record GeneratorVariableDto(String name, boolean required, boolean text) {
}
