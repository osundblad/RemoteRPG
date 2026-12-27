package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThatCode;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** What imported JSON holds is counted before anything is made of it. */
class JsonSizeTests {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final JsonSize SMALL = new JsonSize(3, 10);

    private static void require(JsonMapper mapper, String json) {
        SMALL.require(mapper, json.getBytes(StandardCharsets.UTF_8), "a.json");
    }

    @ParameterizedTest
    @ValueSource(strings = {"[{},{}]", "{\"a\":[1,2,3,4,5]}", "[1,2,3,4,5,6,7,8]", "", "null"})
    void asMuchAsItMayHoldIsLetThrough(String json) {
        assertThatCode(() -> require(JSON, json)).doesNotThrowAnyException();
    }

    @ParameterizedTest
    @ValueSource(strings = {"[{},{},{}]", "[[[[]]]]", "[1,2,3,4,5,6,7,8,9]", "{\"a\":1,\"b\":2,\"c\":3,\"d\":4,\"e\":5}",
            "[{},{},{} and then no JSON"})
    void moreIsRefused(String json) {
        refused(() -> require(JSON, json), HttpStatus.BAD_REQUEST, "a.json holds too much");
    }

    /** It says what is wrong with it. */
    @Test
    void whatIsNoJsonIsLeftToWhoReadsIt() {
        assertThatCode(() -> require(JSON, "[1, no JSON")).doesNotThrowAnyException();
    }

    @Test
    void filesWrittenByHandAreCountedAsTheyAreRead() {
        refused(() -> require(Json5.reader(JSON), "[{a: 1,}, {}, /* one more */ {}]"), HttpStatus.BAD_REQUEST,
                "a.json holds too much");
    }
}
