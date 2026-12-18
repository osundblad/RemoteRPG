package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import tools.jackson.core.json.JsonReadFeature;
import tools.jackson.databind.json.JsonMapper;

import java.util.Set;

/**
 * Files written by hand, read as JSON5: comments, trailing commas, unquoted property names, single quoted strings,
 * and the JSON5 number forms ({@code +1}, {@code .5}, {@code 5.}, {@code Infinity}, {@code NaN}). Plain JSON is
 * JSON5 too. Hexadecimal numbers and line continuations in strings are not read.
 */
final class Json5 {

    /** The extensions of files read as JSON5, in lower case. */
    static final Set<String> EXTENSIONS = Set.of("json", "json5");

    private Json5() {
    }

    /** {@code mapper}, also reading JSON5. */
    static @NonNull JsonMapper reader(JsonMapper mapper) {
        return mapper.rebuild()
                .enable(JsonReadFeature.ALLOW_JAVA_COMMENTS,
                        JsonReadFeature.ALLOW_TRAILING_COMMA,
                        JsonReadFeature.ALLOW_UNQUOTED_PROPERTY_NAMES,
                        JsonReadFeature.ALLOW_SINGLE_QUOTES,
                        JsonReadFeature.ALLOW_LEADING_PLUS_SIGN_FOR_NUMBERS,
                        JsonReadFeature.ALLOW_LEADING_DECIMAL_POINT_FOR_NUMBERS,
                        JsonReadFeature.ALLOW_TRAILING_DECIMAL_POINT_FOR_NUMBERS,
                        JsonReadFeature.ALLOW_NON_NUMERIC_NUMBERS)
                .build();
    }
}
