package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import se.eris.rrpg.remoterpg.store.DelayedWrites;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** The game masters are told once that their campaign is not saved, and once that it is again. */
class UnsavedCampaignsTests {

    private static final Duration AFTER = Duration.ofMinutes(2);
    private static final Instant SINCE = Instant.parse("2026-12-25T17:42:00Z");

    private final DelayedWrites writes = mock(DelayedWrites.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final UnsavedCampaigns unsaved = new UnsavedCampaigns(writes, events, AFTER);
    private final UUID campaign = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();

    @Test
    void eachCampaignIsToldOnceThatItIsNotSaved_andOnceThatItIsAgain() {
        when(writes.unsavedFor(AFTER)).thenReturn(Map.of(campaign, SINCE));
        unsaved.look();
        unsaved.look();

        verify(events).publishEvent(new SavingChanged(campaign, SINCE));
        assertThat(unsaved.since(campaign)).isEqualTo(SINCE);
        assertThat(unsaved.since(other)).isNull();
        assertThat(unsaved.longest()).isEqualTo(SINCE);

        when(writes.unsavedFor(AFTER)).thenReturn(Map.of());
        unsaved.look();
        unsaved.look();

        verify(events).publishEvent(new SavingChanged(campaign, null));
        assertThat(unsaved.since(campaign)).isNull();
        assertThat(unsaved.longest()).isNull();
        verifyNoMoreInteractions(events);
    }

    @Test
    void aLaterTimeIsTold_whenItWasSavedInBetweenAndIsNotAgain() {
        when(writes.unsavedFor(AFTER)).thenReturn(Map.of(campaign, SINCE));
        unsaved.look();
        when(writes.unsavedFor(AFTER)).thenReturn(Map.of(campaign, SINCE.plusSeconds(300)));
        unsaved.look();

        verify(events).publishEvent(new SavingChanged(campaign, SINCE.plusSeconds(300)));
        assertThat(unsaved.since(campaign)).isEqualTo(SINCE.plusSeconds(300));
    }

    @Test
    void theyAreToldAfterTwoMinutes_laterOnlyWhenEveryChangeWaitsLong() {
        assertThat(UnsavedCampaigns.tellAfter(Duration.ofSeconds(30))).isEqualTo(Duration.ofMinutes(2));
        assertThat(UnsavedCampaigns.tellAfter(Duration.ZERO)).isEqualTo(Duration.ofMinutes(2));
        assertThat(UnsavedCampaigns.tellAfter(Duration.ofMinutes(5))).isEqualTo(Duration.ofMinutes(20));
    }
}
