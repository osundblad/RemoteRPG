package se.eris.rrpg.remoterpg.domain;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class HandoutShownTests {

    @Test
    void keepsWhenItWasShownToTheMicrosecond_asTheDatabaseDoes_soAReloadGivesThePlayersTheSameTime() {
        Handout letter = new Handout(UUID.randomUUID(), UUID.randomUUID(), "Letter");

        letter.markShown(Instant.parse("2026-12-11T18:53:54.457343522Z"));

        assertThat(letter.getShownAt()).isEqualTo(Instant.parse("2026-12-11T18:53:54.457343Z"));
    }
}
