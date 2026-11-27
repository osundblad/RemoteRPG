package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The checks of names and of the turns a state lasts, shared by the board, the settings and the archives. */
class BoardValidationTests {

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
}
