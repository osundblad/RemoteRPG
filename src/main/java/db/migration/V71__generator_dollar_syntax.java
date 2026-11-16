package db.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import tools.jackson.databind.node.StringNode;

import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Rewrites the stored random tables from the syntax that is no longer read: in a row's {@code result} a table roll
 * {@code [name]} becomes {@code $[name]}; in results and attribute values an expression reference {@code ${1}}
 * becomes {@code $1}; and everywhere {@code Math.min(...)} (and the other functions) loses its {@code Math.}. A
 * {@code $$} stays a literal {@code $}, as before.
 */
public class V71__generator_dollar_syntax extends BaseJavaMigration {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final Pattern MATH = Pattern.compile("\\bMath\\.(min|max|floor|ceil|round|abs|clamp)\\(");
    private static final Pattern TABLE_NAME = Pattern.compile("[\\p{L}\\p{N}_]+");
    private static final Pattern DIGITS = Pattern.compile("\\s*\\d+\\s*");

    @Override
    public void migrate(Context context) throws Exception {
        Map<UUID, String> changed = new LinkedHashMap<>();
        try (Statement select = context.getConnection().createStatement();
             ResultSet rows = select.executeQuery("SELECT id, content FROM generator_table")) {
            while (rows.next()) {
                String content = rows.getString("content");
                String rewritten = rewrite(content);
                if (!rewritten.equals(content)) {
                    changed.put(rows.getObject("id", UUID.class), rewritten);
                }
            }
        }
        try (PreparedStatement update = context.getConnection()
                .prepareStatement("UPDATE generator_table SET content = ? WHERE id = ?")) {
            for (Map.Entry<UUID, String> row : changed.entrySet()) {
                update.setString(1, row.getValue());
                update.setObject(2, row.getKey());
                update.addBatch();
            }
            update.executeBatch();
        }
    }

    /** A stored table (JSON) in the current syntax; text that is not JSON is left as it is. */
    static String rewrite(String content) {
        JsonNode table;
        try {
            table = JSON.readTree(content);
        } catch (RuntimeException e) {
            return content;
        }
        return JSON.writeValueAsString(rewrite(table, null));
    }

    /** {@code field} is the name the node is the value of (null: none). */
    private static JsonNode rewrite(JsonNode node, String field) {
        if (node instanceof ObjectNode object) {
            ObjectNode copy = JSON.createObjectNode();
            for (Map.Entry<String, JsonNode> property : object.properties()) {
                copy.set(withoutMath(property.getKey()), rewrite(property.getValue(), property.getKey()));
            }
            return copy;
        }
        if (node instanceof ArrayNode array) {
            ArrayNode copy = JSON.createArrayNode();
            // the values of an attribute are what an array under "attributes" holds
            array.forEach(element -> copy.add(rewrite(element, field)));
            return copy;
        }
        if (node.isString()) {
            String text = withoutMath(node.asString());
            if ("result".equals(field)) {
                text = dollarSyntax(text, true);
            } else if (field != null && !isTableField(field)) {
                // attribute values: their keys are the attribute names
                text = dollarSyntax(text, false);
            }
            return StringNode.valueOf(text);
        }
        return node;
    }

    /** The fields of a table or row that are not attribute values (whose field is the attribute's name). */
    private static boolean isTableField(String field) {
        return switch (field) {
            case "name", "type", "value", "range", "parameters", "expressions", "limits", "weightMods", "id" -> true;
            default -> false;
        };
    }

    private static String withoutMath(String text) {
        return MATH.matcher(text).replaceAll(m -> Matcher.quoteReplacement(m.group(1) + "("));
    }

    /**
     * {@code [name]} (where it was a roll: in a result, not after an odd number of {@code $}) to {@code $[name]},
     * and {@code ${1}} to {@code $1}.
     */
    static String dollarSyntax(String text, boolean result) {
        StringBuilder out = new StringBuilder(text.length());
        int i = 0;
        while (i < text.length()) {
            int dollars = 0;
            while (i + dollars < text.length() && text.charAt(i + dollars) == '$') {
                dollars++;
            }
            if (dollars > 0) {
                out.append("$".repeat(dollars));
                i += dollars;
                if (dollars % 2 == 1 && i < text.length() && text.charAt(i) == '{') {
                    int end = text.indexOf('}', i);
                    if (end > 0 && DIGITS.matcher(text.substring(i + 1, end)).matches()) {
                        out.append(text.substring(i + 1, end).strip()); // ${1} -> $1
                        i = end + 1;
                    }
                    continue;
                }
                if (dollars % 2 == 1) {
                    // $[name] and the like are already the current syntax: keep the character after the $ too
                    if (i < text.length()) {
                        out.append(text.charAt(i));
                        i++;
                    }
                    continue;
                }
            }
            if (i < text.length() && text.charAt(i) == '[' && result) {
                int end = text.indexOf(']', i);
                if (end > 0 && TABLE_NAME.matcher(text.substring(i + 1, end)).matches()) {
                    out.append('$').append(text, i, end + 1);
                    i = end + 1;
                    continue;
                }
            }
            if (i < text.length()) {
                out.append(text.charAt(i));
                i++;
            }
        }
        return out.toString();
    }
}
