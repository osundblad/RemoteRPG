package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.GameMap;
import se.eris.rrpg.remoterpg.domain.Light;
import se.eris.rrpg.remoterpg.domain.Token;
import se.eris.rrpg.remoterpg.domain.TokenType;
import se.eris.rrpg.remoterpg.dto.TokenDto;
import se.eris.rrpg.remoterpg.fog.FogCalculator;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A big token sees and shines from its centre as far beyond its edge as a token of one square does beyond its own: half
 * a square further for each square it is wider. Seeing nothing, in the dark or at all, stays nothing.
 */
class TokenReachTests {

    private static TokenDto token(double size, int vision, int darkSight, Light light) {
        Token token = new Token(UUID.randomUUID(), UUID.randomUUID(), TokenType.PC, "Hero", 140, 210, "#ffffff", null,
                null);
        token.setSize(size);
        token.setVisionRadius(vision);
        token.setDarkSight(darkSight);
        token.setLight(light);
        return TokenDto.from(token, null);
    }

    @ParameterizedTest
    @CsvSource({"1, 6, 2, 6, 2", "0.5, 6, 2, 6, 2", "2, 6, 2, 6.5, 2.5", "4, 6, 2, 7.5, 3.5", "4, 6, 0, 7.5, 0",
            "4, 0, 0, 0, 0"})
    void aPcSeesFromItsEdge(double size, int vision, int darkSight, double reach, double darkReach) {
        GameMap map = new GameMap();
        map.setAmbientLight("#000000"); // too dark to see anything unlit beyond its dark sight

        FogCalculator.Eye eye = FogService.eye(token(size, vision, darkSight, null), map);

        assertThat(eye.x()).isEqualTo(140);
        assertThat(eye.y()).isEqualTo(210);
        assertThat(eye.radiusSquares()).isEqualTo(reach);
        assertThat(eye.darkSquares()).isEqualTo(darkReach);
    }

    @ParameterizedTest
    @CsvSource({"1, 280", "0.5, 280", "3, 350", "4, 385"})
    void aCarriedLightShinesFromItsEdge(double size, double radius) {
        Light torch = new Light(4, "#ffcc88", 1, true, true);

        List<LightService.Shining> lit = LightService.lit(List.of(), List.of(token(size, 6, 0, torch)));

        assertThat(lit).singleElement().satisfies(shining -> {
            assertThat(shining.lamp().radius()).isEqualTo(radius);
            assertThat(shining.light()).isEqualTo(torch);
        });
    }
}
