package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import se.eris.rrpg.remoterpg.domain.GameTime;
import se.eris.rrpg.remoterpg.domain.Light;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * How a light a token carries burns down in in-game time (see {@link TimeKeeper#burning}), and how the time is told: the
 * pure rules, without a campaign.
 */
class LightBurningTests {

    private static final long HOUR = GameTime.HOUR;
    private static final Light LAMP = new Light(4, "#ffaa33", 1, true, true);
    private static final Light TORCH = LAMP.withBurnsFor(HOUR);

    @Nested
    class Burning {

        @Test
        void aLightThatBurnsForEverHasNoTime() {
            assertThat(TimeKeeper.burning(null, LAMP, true, 100L)).isEqualTo(LAMP);
        }

        @Test
        void lit_itGoesOutAfterItsTime() {
            assertThat(TimeKeeper.burning(null, TORCH, true, 100L).outAt()).isEqualTo(100 + HOUR);
        }

        @Test
        void stillLit_itKeepsWhenItGoesOut() {
            Light burning = TORCH.withOutAt(500L);

            assertThat(TimeKeeper.burning(burning, TORCH.withRange(6), true, 400L))
                    .extracting(Light::outAt, Light::range).containsExactly(500L, 6.0);
        }

        @Test
        void putOut_itKeepsWhatIsLeft_andLitAgainBurnsThatLong() {
            Light out = TimeKeeper.burning(TORCH.withOutAt(1000L), TORCH.withLit(false), false, 400L);
            assertThat(out).extracting(Light::lit, Light::left, Light::outAt).containsExactly(false, 600L, null);

            assertThat(TimeKeeper.burning(out, TORCH, false, 2000L).outAt()).isEqualTo(2600L);
        }

        @Test
        void litWhenBurntOut_itIsANewOne() {
            Light burntOut = TORCH.withLit(false).withLeft(0L);

            assertThat(TimeKeeper.burning(burntOut, TORCH, false, 50L).outAt()).isEqualTo(50 + HOUR);
        }

        @Test
        void aNewLengthStartsItOver() {
            Light burning = TORCH.withOutAt(500L);

            assertThat(TimeKeeper.burning(burning, TORCH.withBurnsFor(2 * HOUR), true, 400L).outAt())
                    .isEqualTo(400 + 2 * HOUR);
        }

        @Test
        void onlyTheGmSaysHowLongItBurns() {
            assertThat(TimeKeeper.burning(null, TORCH, false, 0L).burnsFor()).isNull();
            assertThat(TimeKeeper.burning(TORCH.withOutAt(10L), LAMP, false, 0L).burnsFor()).isEqualTo(HOUR);
        }

        @Test
        void whileTheTimeIsNotKeptALitLightDoesNotBurnDown() {
            assertThat(TimeKeeper.burning(null, TORCH, true, null)).extracting(Light::outAt, Light::left)
                    .containsExactly(null, null);
        }

        @Test
        void whatIsSentOfItsTimeCountsForNothing() {
            assertThat(BoardValidation.light(TORCH.withOutAt(5L).withLeft(7L)))
                    .extracting(Light::outAt, Light::left).containsExactly(null, null);
        }

        @Test
        void anObjectsLightNeverBurnsOut() {
            assertThat(BoardValidation.objectLight(TORCH).burnsFor()).isNull();
            assertThat(BoardValidation.objectLight(null)).isNull();
        }
    }

    @Test
    void aNewOneBurnsForItsWholeTime_orForEverWhileTheTimeIsNotKept() {
        Light burntOut = TORCH.withLit(false).withLeft(0L);

        assertThat(TimeKeeper.relit(burntOut, 100L)).extracting(Light::lit, Light::outAt, Light::left)
                .containsExactly(true, 100 + HOUR, null);
        assertThat(TimeKeeper.relit(burntOut, null).outAt()).isNull();
    }

    @Test
    void whatALightHasLeft() {
        assertThat(TimeKeeper.left(null, 0L)).isNull();
        assertThat(TimeKeeper.left(LAMP, 0L)).isNull();
        assertThat(TimeKeeper.left(TORCH.withOutAt(100L), 160L)).isZero();
        assertThat(TimeKeeper.left(TORCH.withOutAt(100L), null)).isNull();
        assertThat(TimeKeeper.left(TORCH.withLit(false).withLeft(30L), 0L)).isEqualTo(30L);
    }

    @ParameterizedTest
    @CsvSource({"0, Day 1 · 00:00", "29400, Day 1 · 08:10", "86399, Day 1 · 23:59", "224400, Day 3 · 14:20"})
    void theTimeIsToldAsDayAndHour(long seconds, String text) {
        assertThat(GameTime.text(seconds)).isEqualTo(text);
    }

    @Test
    void aRestsLengthIsFoundByItsNameInAnyCase_andATurnHasNoneUntilGiven() {
        GameTime time = GameTime.DEFAULT.withRestMinutes(Map.of("Long rest", 480));

        assertThat(time.restSeconds(" long REST ")).isEqualTo(8 * HOUR);
        assertThat(time.restSeconds("Nap")).isZero();
        assertThat(time.restSeconds(null)).isZero();
        assertThat(time.turnSeconds()).isZero();
        assertThat(time.withTurnMinutes(10).turnSeconds()).isEqualTo(600);
    }

    @Test
    void thePlayersGetTheTimeWithoutWhatItIsNowWhileHidden() {
        GameTime kept = GameTime.DEFAULT.withKept(true).withNow(100L);

        assertThat(kept.forPlayers()).isSameAs(kept);
        assertThat(kept.withPlayersSee(false).forPlayers().now()).isNull();
    }
}
