package se.eris.rrpg.remoterpg.dto;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.dto.WoundDto.Level;

import static org.assertj.core.api.Assertions.assertThat;

class WoundDtoTests {

    @Test
    void theLevelIsHowMuchOfTheMaxHpIsLost() {
        assertThat(WoundDto.level(9, 10)).isEqualTo(Level.LIGHT); // 10%
        assertThat(WoundDto.level(8, 10)).isEqualTo(Level.WOUNDED); // 20%
        assertThat(WoundDto.level(5, 10)).isEqualTo(Level.WOUNDED); // 50%
        assertThat(WoundDto.level(4, 10)).isEqualTo(Level.HEAVY); // 60%
        assertThat(WoundDto.level(1, 10)).isEqualTo(Level.HEAVY); // 90%
        assertThat(WoundDto.level(0, 10)).isEqualTo(Level.DOWN);
        assertThat(WoundDto.level(-3, 10)).isEqualTo(Level.DOWN);
    }

    @Test
    void playersKeepTheLevelWithoutTheNumbers() {
        assertThat(new WoundDto("Chest", false, 2, 6).redacted())
                .isEqualTo(new WoundDto("Chest", false, null, null, Level.HEAVY));
    }
}
