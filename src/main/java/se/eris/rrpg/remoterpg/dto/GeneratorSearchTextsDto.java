package se.eris.rrpg.remoterpg.dto;

import java.util.List;
import java.util.Map;

/**
 * The texts a project's tables and forms are found by in its search on the Tables page, by name: a table's lines (see
 * {@link se.eris.rrpg.remoterpg.generator.TableJson#searchLines()}) and a form's own text (which holds its labels), and
 * the labels of the tables that have some.
 */
public record GeneratorSearchTextsDto(Map<String, String> tables, Map<String, String> forms,
                                      Map<String, List<String>> tableLabels) {
}
