package se.eris.rrpg.remoterpg.service;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.Refusals;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.repository.TokenRepository;

import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.argumentSet;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The checks of the values commands bring (names, labels, sizes, colours, lights, turns), shared by the board, the
 * settings and the archives: each refusal with its message, and each value at its limit accepted as it is stored.
 */
class BoardValidationTests {

    @Test
    void aThingOnTheMapIsFoundByItsId_withoutAnIdA400_andNotOnTheMapA404() {
        UUID mapId = UUID.randomUUID();
        UUID tokenId = UUID.randomUUID();
        Token token = new Token();
        TokenRepository tokens = mock(TokenRepository.class);
        when(tokens.findByIdAndMapId(any(), any())).thenAnswer(
                call -> call.getArgument(0).equals(tokenId) && call.getArgument(1).equals(mapId)
                        ? Optional.of(token) : Optional.empty());

        assertThat(BoardValidation.requireOnMap(tokens, tokenId, mapId, "Token")).isSameAs(token);
        Refusals.refused(() -> BoardValidation.requireOnMap(tokens, null, mapId, "Token"), HttpStatus.BAD_REQUEST,
                "Token id is required");
        Refusals.refused(() -> BoardValidation.requireOnMap(tokens, tokenId, UUID.randomUUID(), "Token"),
                HttpStatus.NOT_FOUND, "Token not found");
        Refusals.refused(() -> BoardValidation.requireOnMap(tokens, UUID.randomUUID(), mapId, "Token"),
                HttpStatus.NOT_FOUND, "Token not found");
    }

    @Test
    void aNameIsStrippedOfWhiteSpace_UnicodesToo() {
        assertThat(BoardValidation.name("  Cave ", 10, "Map name")).isEqualTo("Cave");
        assertThat(BoardValidation.name(" Cave　", 10, "Map name")).isEqualTo("Cave");
        assertThat(BoardValidation.name("x".repeat(10), 10, "Map name")).hasSize(10);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {" ", " ", "elevenchars"})
    void aNameIsOneToMaxCharacters(String name) {
        assertThatThrownBy(() -> BoardValidation.name(name, 10, "Map name"))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Map name must be 1-10 characters");
    }

    @Test
    void aStateLastsOneToNinetyNineTurns() {
        assertThatCode(() -> BoardValidation.requireStateTurns(1)).doesNotThrowAnyException();
        assertThatCode(() -> BoardValidation.requireStateTurns(BoardValidation.MAX_STATE_TURNS))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> BoardValidation.requireStateTurns(0))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Turns must be between 1 and 99");
        assertThatThrownBy(() -> BoardValidation.requireStateTurns(BoardValidation.MAX_STATE_TURNS + 1))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("Turns must be between 1 and 99");
    }

    private static Light light(double range, String color, double intensity) {
        return new Light(range, color, intensity, true, true);
    }

    static Stream<Arguments> refusals() {
        String strokeWidth = "Stroke width must be from 0.5 to 1000";
        String objectSize = "Object size must be between 0.1 and 50.0 squares";
        String reach = "A light must reach between 0.5 and 30 squares";
        String brightness = "Brightness must be between 0.1 and 1";
        String color = "Color must be a hex value like #aabbcc or #aabbcc80";
        String opacity = "Opacity must be between 0.1 and 1";
        return Stream.of(
                refused("a turn of 0", () -> BoardValidation.requireTurn(0), "Turn must be between 1 and 9999"),
                refused("a turn of 10000", () -> BoardValidation.requireTurn(10_000),
                        "Turn must be between 1 and 9999"),
                refused("a stroke width of no number", () -> BoardValidation.requireStrokeWidth(Double.NaN),
                        strokeWidth),
                refused("an infinite stroke width",
                        () -> BoardValidation.requireStrokeWidth(Double.POSITIVE_INFINITY), strokeWidth),
                refused("a stroke width of 0.49", () -> BoardValidation.requireStrokeWidth(0.49), strokeWidth),
                refused("a stroke width of 1000.01", () -> BoardValidation.requireStrokeWidth(1000.01), strokeWidth),
                refused("a door 3 pixels thick", () -> BoardValidation.requireDoorThickness(3),
                        "The door thickness must be between 4 and 40 pixels"),
                refused("a door 41 pixels thick", () -> BoardValidation.requireDoorThickness(41),
                        "The door thickness must be between 4 and 40 pixels"),
                refused("no token label", () -> BoardValidation.tokenLabel(null),
                        "Token label must be 1-50 characters"),
                refused("a blank token label", () -> BoardValidation.tokenLabel("  "),
                        "Token label must be 1-50 characters"),
                refused("a token label of 51 characters", () -> BoardValidation.tokenLabel("x".repeat(51)),
                        "Token label must be 1-50 characters"),
                refused("vision of -1", () -> BoardValidation.visionRadius(-1),
                        "Vision must be between 0 and 30 squares"),
                refused("vision of 31", () -> BoardValidation.visionRadius(31),
                        "Vision must be between 0 and 30 squares"),
                refused("a wall end off the board", () -> BoardValidation.requireWallSegment(0, 0, 100_001, 0),
                        "Coordinate out of range"),
                refused("a wall end of no number", () -> BoardValidation.requireWallSegment(Double.NaN, 0, 5, 0),
                        "Coordinate out of range"),
                refused("a wall shorter than a pixel", () -> BoardValidation.requireWallSegment(1, 1, 1.5, 1.5),
                        "Wall is too short"),
                refused("no solid colour", () -> BoardValidation.solidColor(null, "Grid color"),
                        "Grid color must be a hex value like #aabbcc"),
                refused("a solid colour with an alpha byte", () -> BoardValidation.solidColor("#aabbcc80", "Grid"),
                        "Grid must be a hex value like #aabbcc"),
                refused("a wall colour of three digits", () -> BoardValidation.requireWallColor("#abc"),
                        "Wall color must be a hex value like #aabbcc or #aabbcc80"),
                refused("a note title of 101 characters", () -> BoardValidation.noteTitle("t".repeat(101)),
                        "Note title must be at most 100 characters"),
                refused("a note text of 10001 characters", () -> BoardValidation.noteText("t".repeat(10_001)),
                        "Note text is too long"),
                refused("no object name", () -> BoardValidation.objectName(null),
                        "Object name must be 1-50 characters"),
                refused("a blank object name", () -> BoardValidation.objectName(" "),
                        "Object name must be 1-50 characters"),
                refused("an object name of 51 characters", () -> BoardValidation.objectName("o".repeat(51)),
                        "Object name must be 1-50 characters"),
                refused("an object size of no number", () -> BoardValidation.objectSize(Double.NaN), objectSize),
                refused("an object size of 0.09", () -> BoardValidation.objectSize(0.09), objectSize),
                refused("an object size of 50.01", () -> BoardValidation.objectSize(50.01), objectSize),
                refused("an opacity of no number", () -> BoardValidation.opacity(Double.NaN), opacity),
                refused("an opacity of 0.09", () -> BoardValidation.opacity(0.09), opacity),
                refused("an opacity of 1.01", () -> BoardValidation.opacity(1.01), opacity),
                refused("vision in darkness of -1", () -> BoardValidation.visionLimit(-1),
                        "Vision in darkness must be between 0 and 30 squares"),
                refused("vision in darkness of 31", () -> BoardValidation.visionLimit(31),
                        "Vision in darkness must be between 0 and 30 squares"),
                refused("a light reaching no number", () -> BoardValidation.light(light(Double.NaN, "#ffffff", 1)),
                        reach),
                refused("a light reaching 0.49", () -> BoardValidation.light(light(0.49, "#ffffff", 1)), reach),
                refused("a light reaching 30.01", () -> BoardValidation.light(light(30.01, "#ffffff", 1)), reach),
                refused("a light of no brightness", () -> BoardValidation.light(light(5, "#ffffff", Double.NaN)),
                        brightness),
                refused("a light of brightness 0.09", () -> BoardValidation.light(light(5, "#ffffff", 0.09)),
                        brightness),
                refused("a light of brightness 1.01", () -> BoardValidation.light(light(5, "#ffffff", 1.01)),
                        brightness),
                refused("a light without a colour", () -> BoardValidation.light(light(5, null, 1)),
                        "Light color must be a hex value like #aabbcc"),
                refused("dark sight of -1", () -> BoardValidation.darkSight(-1),
                        "Dark sight must be between 0 and 30 squares"),
                refused("dark sight of 31", () -> BoardValidation.darkSight(31),
                        "Dark sight must be between 0 and 30 squares"),
                refused("a rotation of no number", () -> BoardValidation.requireRotation(Double.NaN),
                        "Rotation out of range"),
                refused("an infinite rotation", () -> BoardValidation.requireRotation(Double.NEGATIVE_INFINITY),
                        "Rotation out of range"),
                refused("an infinite coordinate", () -> BoardValidation.requireCoordinate(Double.POSITIVE_INFINITY),
                        "Coordinate out of range"),
                refused("a coordinate of -100001", () -> BoardValidation.requireCoordinate(-100_001),
                        "Coordinate out of range"),
                refused("no colour", () -> BoardValidation.requireColor(null), color),
                refused("a colour of three digits", () -> BoardValidation.requireColor("#abc"), color),
                refused("a colour of seven digits", () -> BoardValidation.requireColor("#aabbcc8"), color));
    }

    private static Arguments refused(String name, ThrowingCallable call, String message) {
        return argumentSet(name, call, message);
    }

    @ParameterizedTest
    @MethodSource
    void refusals(ThrowingCallable call, String message) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
            assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(e.getReason()).isEqualTo(message);
        });
    }

    /** Values at their limits, and missing ones that have a default, and what is stored of them. */
    static Stream<Arguments> atTheirLimits() {
        return Stream.of(
                accepted("turns 1 and 9999", () -> {
                    BoardValidation.requireTurn(1);
                    BoardValidation.requireTurn(BoardValidation.MAX_TURN);
                    return "ok";
                }, "ok"),
                accepted("stroke widths 0.5 and 1000", () -> {
                    BoardValidation.requireStrokeWidth(0.5);
                    BoardValidation.requireStrokeWidth(BoardValidation.MAX_STROKE_WIDTH);
                    return "ok";
                }, "ok"),
                accepted("doors 4 and 40 pixels thick", () -> {
                    BoardValidation.requireDoorThickness(4);
                    BoardValidation.requireDoorThickness(40);
                    return "ok";
                }, "ok"),
                accepted("a token label of 50 characters, trimmed",
                        () -> BoardValidation.tokenLabel(" " + "x".repeat(50) + " "), "x".repeat(50)),
                accepted("vision of 0", () -> BoardValidation.visionRadius(0), 0),
                accepted("vision of 30", () -> BoardValidation.visionRadius(30), 30),
                accepted("a wall a pixel long at the board's edge", () -> {
                    BoardValidation.requireWallSegment(100_000, -100_000, 99_999, -100_000);
                    return "ok";
                }, "ok"),
                accepted("a solid colour, in lower case", () -> BoardValidation.solidColor("#AABBCC", "Grid"),
                        "#aabbcc"),
                accepted("no note title is Note", () -> BoardValidation.noteTitle(null), "Note"),
                accepted("a blank note title is Note", () -> BoardValidation.noteTitle(" "), "Note"),
                accepted("a note title of 100 characters", () -> BoardValidation.noteTitle("t".repeat(100)),
                        "t".repeat(100)),
                accepted("no note text is empty", () -> BoardValidation.noteText(null), ""),
                accepted("a note text of 10000 characters", () -> BoardValidation.noteText("t".repeat(10_000)),
                        "t".repeat(10_000)),
                accepted("an object name of 50 characters, trimmed",
                        () -> BoardValidation.objectName(" " + "o".repeat(50)), "o".repeat(50)),
                accepted("an object size of 0.1", () -> BoardValidation.objectSize(0.1), 0.1),
                accepted("an object size of 50, two decimals kept", () -> BoardValidation.objectSize(49.996), 50.0),
                accepted("an opacity of 0.1", () -> BoardValidation.opacity(0.1), 0.1),
                accepted("an opacity of 1", () -> BoardValidation.opacity(1), 1.0),
                accepted("no vision in darkness", () -> BoardValidation.visionLimit(null), null),
                accepted("vision in darkness of 0", () -> BoardValidation.visionLimit(0), 0),
                accepted("vision in darkness of 30", () -> BoardValidation.visionLimit(30), 30),
                accepted("no light", () -> BoardValidation.light(null), null),
                accepted("the faintest, shortest light, its colour in lower case",
                        () -> BoardValidation.light(light(0.5, "#FFAA00", 0.1)), light(0.5, "#ffaa00", 0.1)),
                accepted("the brightest, farthest light, kept to a tenth and two decimals",
                        () -> BoardValidation.light(light(29.96, "#ffffff", 0.996)), light(30, "#ffffff", 1)),
                accepted("dark sight of 0", () -> BoardValidation.darkSight(0), 0),
                accepted("dark sight of 30", () -> BoardValidation.darkSight(30), 30),
                accepted("no rotation", () -> {
                    BoardValidation.requireRotation(null);
                    return "ok";
                }, "ok"),
                accepted("colours with and without an alpha byte", () -> {
                    BoardValidation.requireColor("#aabbcc80");
                    BoardValidation.requireColor("#AABBCC");
                    return "ok";
                }, "ok"));
    }

    private static Arguments accepted(String name, Supplier<Object> value, Object stored) {
        return argumentSet(name, value, stored);
    }

    @ParameterizedTest
    @MethodSource
    void atTheirLimits(Supplier<Object> value, Object stored) {
        assertThat(value.get()).isEqualTo(stored);
    }
}
