package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** What imported JSON holds is counted before anything is made of it. */
class JsonSizeTests {

    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final JsonSize SMALL = new JsonSize(3, 20, 1);

    private static void require(JsonMapper mapper, String json) {
        SMALL.require(mapper, json.getBytes(StandardCharsets.UTF_8), "a.json");
    }

    @ParameterizedTest
    @ValueSource(strings = {"[{},{}]", "{\"a\":[1,2,3,4,5,6,7,8,9,10]}", "[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]", "", "null"})
    void asMuchAsItMayHoldIsLetThrough(String json) {
        assertThatCode(() -> require(JSON, json)).doesNotThrowAnyException();
    }

    @ParameterizedTest
    @ValueSource(strings = {"[{},{},{}]", "[[[[]]]]", "[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17]",
            "[true,false,null,1.5,2.5,\"a\",\"b\",\"c\",\"d\",\"e\"]", "{\"a\":1,\"b\":2,\"c\":3,\"d\":4,\"e\":5,\"f\":6}",
            "[{},{},{} and then no JSON"})
    void moreIsRefused(String json) {
        refused(() -> require(JSON, json), HttpStatus.BAD_REQUEST, "a.json holds too much");
    }

    @Test
    void aNumberReadAsATextCountsAsOne() {
        JsonSize texts = new JsonSize(3, 20, 2);
        assertThat(new JsonSize.Room(texts).takes(JSON, "[1,2,3,4,5,6,7,8]".getBytes(StandardCharsets.UTF_8))).isTrue();
        assertThat(new JsonSize.Room(texts).takes(JSON, "[1,2,3,4,5,6,7,8,9]".getBytes(StandardCharsets.UTF_8)))
                .isFalse();
    }

    /** Every row with ten attributes, and the rest a row may have. */
    @Test
    void aTableOfAsManyRowsAsItMayHaveIsLetThrough() {
        String attributes = IntStream.range(0, 10).mapToObj(i -> "\"a" + i + "\":[\"b\",\"c\"]")
                .collect(Collectors.joining(",", "{", "}"));
        String row = "{\"weight\":1,\"result\":\"r\",\"attributes\":" + attributes
                + ",\"weightMods\":{\"a\":\"1\"},\"parameters\":[\"1\"],\"expressions\":[\"a\"],\"limit\":1,"
                + "\"limits\":{\"a\":1},\"forms\":{\"f\":\"1\"}}";
        String table = "{\"entries\":[" + (row + ",").repeat(GeneratorService.MAX_ROWS - 1) + row + "]}";
        assertThatCode(() -> JsonSize.TABLE.require(JSON, table.getBytes(StandardCharsets.UTF_8), "The table"))
                .doesNotThrowAnyException();
    }

    @Test
    void filesReadTogetherShareTheRoom() {
        JsonSize.Room room = new JsonSize.Room(SMALL);
        byte[] two = "[{}]".getBytes(StandardCharsets.UTF_8);
        assertThat(room.takes(JSON, two)).isTrue();
        assertThat(room.takes(JSON, two)).isFalse();
        assertThat(room.takes(JSON, "1".getBytes(StandardCharsets.UTF_8))).as("none is left").isFalse();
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
