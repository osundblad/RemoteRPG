package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** A light's own rules of burning down: lit anew, and how long it has left. */
class LightTimeTests {

    private static final long HOUR = GameTime.HOUR;
    private static final Light LAMP = new Light(4, "#ffaa33", 1, true, true);
    private static final Light TORCH = LAMP.withBurnsFor(HOUR);

    @Test
    void aNewOneBurnsForItsWholeTime_orForEverWhileTheTimeIsNotKept() {
        Light burntOut = TORCH.withLit(false).withLeft(0L);

        assertThat(burntOut.relit(100L)).extracting(Light::lit, Light::outAt, Light::left)
                .containsExactly(true, 100 + HOUR, null);
        assertThat(burntOut.relit(null).outAt()).isNull();
        assertThat(LAMP.withLit(false).relit(100L)).extracting(Light::lit, Light::outAt)
                .containsExactly(true, null);
    }

    @Test
    void whatALightHasLeft() {
        assertThat(LAMP.leftAt(0L)).isNull();
        assertThat(TORCH.withOutAt(100L).leftAt(60L)).isEqualTo(40L);
        assertThat(TORCH.withOutAt(100L).leftAt(160L)).isZero();
        assertThat(TORCH.withOutAt(100L).leftAt(null)).isNull();
        assertThat(TORCH.leftAt(0L)).isNull();
        assertThat(TORCH.withLit(false).withLeft(30L).leftAt(0L)).isEqualTo(30L);
    }
}
