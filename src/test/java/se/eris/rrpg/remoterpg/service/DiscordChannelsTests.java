package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import se.eris.rrpg.remoterpg.domain.DiscordLink;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;
import se.eris.rrpg.remoterpg.repository.DiscordLinkRepository;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The campaigns' Discord channels as play asks about them: read once, then answered from memory until somebody says
 * the row changed; what a post leaves in the row waits for the campaign's next save.
 */
class DiscordChannelsTests {

    private static final UUID CAMPAIGN = UUID.randomUUID();
    private static final DiscordWebhook WEBHOOK = new DiscordWebhook("123", "token-of-twenty-chars-x", null);
    private static final Instant AT = Instant.parse("2026-12-11T20:00:00.123456789Z");
    /** As Postgres keeps it: to the microsecond. */
    private static final OffsetDateTime KEPT = OffsetDateTime.of(2026, 12, 11, 20, 0, 0, 123_456_000, ZoneOffset.UTC);

    private final DiscordLinkRepository links = mock(DiscordLinkRepository.class);
    private final PlayState state = mock(PlayState.class);
    private final DiscordChannels channels = new DiscordChannels(links, state);

    @BeforeEach
    void noTransactionIsUnderWay() {
        doAnswer(invocation -> {
            invocation.<Runnable>getArgument(0).run();
            return null;
        }).when(state).afterCommit(any());
    }

    private static DiscordLink link() {
        return new DiscordLink(CAMPAIGN, WEBHOOK, "Hook", Instant.EPOCH);
    }

    @Test
    void theChannelIsReadOnce_andThatThereIsNoneIsAnAnswerToo() {
        UUID without = UUID.randomUUID();
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link()));
        when(links.findById(without)).thenReturn(Optional.empty());

        for (int i = 0; i < 3; i++) {
            assertThat(channels.takingMessages(CAMPAIGN)).contains(WEBHOOK);
            assertThat(channels.takingMessages(without)).isEmpty();
        }

        verify(links, times(1)).findById(CAMPAIGN);
        verify(links, times(1)).findById(without);
        verify(state, never()).sendLogs(any());
    }

    @Test
    void aStoppedChannelTakesNoMessages() {
        DiscordLink stopped = link();
        stopped.setStoppedAt(Instant.EPOCH);
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(stopped));

        assertThat(channels.takingMessages(CAMPAIGN)).isEmpty();
    }

    @Test
    void aChangedOrForgottenChannelIsReadAgain() {
        when(links.findById(CAMPAIGN)).thenReturn(Optional.empty());
        assertThat(channels.takingMessages(CAMPAIGN)).isEmpty();

        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link()));
        assertThat(channels.takingMessages(CAMPAIGN)).as("not asked again yet").isEmpty();
        channels.changed(CAMPAIGN);
        assertThat(channels.takingMessages(CAMPAIGN)).contains(WEBHOOK);

        when(links.findById(CAMPAIGN)).thenReturn(Optional.empty());
        channels.forget(CAMPAIGN);
        assertThat(channels.takingMessages(CAMPAIGN)).isEmpty();
    }

    @Test
    void aChangeInATransactionCountsOnceItHasCommitted() {
        Runnable[] afterCommit = new Runnable[1];
        doAnswer(invocation -> afterCommit[0] = invocation.getArgument(0)).when(state).afterCommit(any());
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link()));
        assertThat(channels.takingMessages(CAMPAIGN)).contains(WEBHOOK);
        when(links.findById(CAMPAIGN)).thenReturn(Optional.empty());

        channels.changed(CAMPAIGN);
        assertThat(channels.takingMessages(CAMPAIGN)).as("as committed").contains(WEBHOOK);
        afterCommit[0].run();

        assertThat(channels.takingMessages(CAMPAIGN)).isEmpty();
    }

    @Test
    void whatAPostLeavesInTheRowWaitsForTheCampaignsNextSave() {
        channels.posted(CAMPAIGN, WEBHOOK, AT);
        channels.failed(CAMPAIGN, WEBHOOK, AT, "A forum.");

        verify(state).later(CAMPAIGN, "update discord_link set last_posted_at = ?"
                + " where session_id = ? and webhook_id = ? and connected_at <= ?", KEPT, CAMPAIGN, "123", KEPT);
        verify(state).later(CAMPAIGN, "update discord_link set last_failed_at = ?, last_failure = ?"
                + " where session_id = ? and webhook_id = ? and connected_at <= ?", KEPT, "A forum.", CAMPAIGN, "123", KEPT);
        verifyNoInteractions(links);
    }

    @Test
    void aWebhookThatIsGoneIsStoppedAtOnce_andTakesNoMoreMessages() {
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link()));
        assertThat(channels.takingMessages(CAMPAIGN)).contains(WEBHOOK);
        DiscordLink stopped = link();
        stopped.setStoppedAt(AT);
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(stopped));
        when(links.stopped(CAMPAIGN, "123", "token-of-twenty-chars-x", AT, "Gone")).thenReturn(1, 0);

        assertThat(channels.stopped(CAMPAIGN, WEBHOOK, AT, "Gone")).isTrue();
        assertThat(channels.takingMessages(CAMPAIGN)).isEmpty();
        assertThat(channels.stopped(CAMPAIGN, WEBHOOK, AT, "Gone")).as("stopped already").isFalse();
    }

    /** The answer may be lost after the database made the change: nobody posts to the old channel on the chance. */
    @Test
    void whenItIsNotKnownWhetherAChannelWasStopped_itIsReadAgain() {
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link()));
        assertThat(channels.takingMessages(CAMPAIGN)).contains(WEBHOOK);
        when(links.findById(CAMPAIGN)).thenReturn(Optional.empty());
        when(links.stopped(any(), any(), any(), any(), any())).thenThrow(new IllegalStateException("no answer"));

        assertThatThrownBy(() -> channels.stopped(CAMPAIGN, WEBHOOK, AT, "Gone"))
                .isInstanceOf(IllegalStateException.class);

        assertThat(channels.takingMessages(CAMPAIGN)).isEmpty();
    }

    @Test
    void whoReadsTheRowGetsWhatTheLatestPostsLeftInIt() {
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link()));

        assertThat(channels.read(CAMPAIGN)).isPresent();

        InOrder order = inOrder(state, links);
        order.verify(state).sendLogs(CAMPAIGN);
        order.verify(links).findById(CAMPAIGN);
    }
}
