package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import se.eris.rrpg.remoterpg.domain.Combat;
import se.eris.rrpg.remoterpg.dto.CombatDto;
import se.eris.rrpg.remoterpg.repository.GameMapRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.TokenRepository;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * When a fight's turn is checked for away players: once it has stood a moment, a new turn waiting in place of one that
 * did not stand. Whom a turn pings is in {@code DiscordTests}.
 */
class DiscordTurnsTests {

    private static final UUID CAMPAIGN = UUID.randomUUID();
    private static final UUID MAP = UUID.randomUUID();

    private final CampaignDiscord discord = mock(CampaignDiscord.class);
    private final ScheduledExecutorService timer = mock(ScheduledExecutorService.class);
    private final ScheduledFuture<?> check = mock(ScheduledFuture.class);
    private DiscordTurns turns;

    @BeforeEach
    void setUp() {
        when(discord.available()).thenReturn(true);
        doReturn(check).when(timer).schedule(any(Runnable.class), anyLong(), any());
        turns = new DiscordTurns(discord, mock(GameMapRepository.class), mock(TokenRepository.class),
                mock(ParticipantRepository.class), mock(PresenceTracker.class), new TableSignals(), timer,
                Duration.ofSeconds(10));
    }

    private static CombatDto running(UUID current) {
        return new CombatDto(Combat.Stage.RUNNING, current, List.of(), null, false);
    }

    @Test
    void aTurnIsCheckedOnceItHasStoodTenSeconds() {
        turns.combatUpdated(CAMPAIGN, MAP, running(UUID.randomUUID()));

        verify(timer).schedule(any(Runnable.class), eq(10_000L), eq(TimeUnit.MILLISECONDS));
    }

    /** The timer's one thread only starts the check, which reads the database. */
    @Test
    void onceItHasStoodItWaitsNoMoreAndIsLookedAt() {
        UUID hero = UUID.randomUUID();
        turns.combatUpdated(CAMPAIGN, MAP, running(hero));
        assertThat(turns.waits(MAP, hero)).isTrue();
        assertThat(turns.waits(MAP, UUID.randomUUID())).isFalse();
        ArgumentCaptor<Runnable> stood = ArgumentCaptor.forClass(Runnable.class);
        verify(timer).schedule(stood.capture(), anyLong(), any());

        stood.getValue().run();

        verify(discord, timeout(5_000)).postsTurns(CAMPAIGN);
        assertThat(turns.waits(MAP, hero)).isFalse();
    }

    @Test
    void changesWithinTheTurnKeepItWaiting() {
        UUID hero = UUID.randomUUID();
        turns.combatUpdated(CAMPAIGN, MAP, running(hero));
        turns.combatUpdated(CAMPAIGN, MAP, running(hero));

        verify(timer, times(1)).schedule(any(Runnable.class), anyLong(), any());
        verify(check, never()).cancel(false);
    }

    @Test
    void aNewTurnWaitsInPlaceOfOneThatDidNotStand() {
        turns.combatUpdated(CAMPAIGN, MAP, running(UUID.randomUUID()));
        turns.combatUpdated(CAMPAIGN, MAP, running(UUID.randomUUID()));

        verify(check).cancel(false);
        verify(timer, times(2)).schedule(any(Runnable.class), anyLong(), any());
    }

    @Test
    void aFightBetweenRoundsOrOverWaitsForNoTurn() {
        turns.combatUpdated(CAMPAIGN, MAP, running(UUID.randomUUID()));
        turns.combatUpdated(CAMPAIGN, MAP, new CombatDto(Combat.Stage.ROUND_OVER, null, List.of(), null, false));
        turns.combatUpdated(CAMPAIGN, MAP, null);

        verify(check).cancel(false);
        verify(timer, times(1)).schedule(any(Runnable.class), anyLong(), any());
    }

    @Test
    void aServerWithoutDiscordWaitsForNothing() {
        when(discord.available()).thenReturn(false);

        turns.combatUpdated(CAMPAIGN, MAP, running(UUID.randomUUID()));

        verifyNoInteractions(timer);
    }
}
