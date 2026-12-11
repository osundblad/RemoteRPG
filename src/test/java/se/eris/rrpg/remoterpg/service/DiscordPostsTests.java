package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import se.eris.rrpg.remoterpg.domain.DiscordLink;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;
import se.eris.rrpg.remoterpg.repository.DiscordLinkRepository;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Posting a campaign's messages: Discord's answers each lead somewhere (posted, stopped, refused, waited for, tried
 * again until the message's patience runs out), and a campaign's messages go one after another. The pauses take no
 * time: they move the clock on.
 */
class DiscordPostsTests {

    private static final UUID CAMPAIGN = UUID.randomUUID();
    private static final DiscordWebhook WEBHOOK = new DiscordWebhook("123", "token-of-twenty-chars-x", null);
    private static final DiscordClient.Message HELLO = new DiscordClient.Message("Hello", null, null, null);

    private final DiscordClient client = mock(DiscordClient.class);
    private final DiscordLinkRepository links = mock(DiscordLinkRepository.class);
    private final ApplicationEventPublisher events = mock(ApplicationEventPublisher.class);
    private final MovingClock clock = new MovingClock();
    private final List<Duration> paused = new ArrayList<>();
    private DiscordPosts posts;

    /** A clock that only the pauses move. */
    static final class MovingClock extends Clock {
        Instant now = Instant.parse("2026-12-11T20:00:00.123456789Z");

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @BeforeEach
    void setUp() {
        posts = new DiscordPosts(client, links, events, clock, duration -> {
            paused.add(duration);
            clock.now = clock.now.plus(duration);
        }, Runnable::run);
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link(WEBHOOK)));
    }

    private static DiscordLink link(DiscordWebhook webhook) {
        return new DiscordLink(CAMPAIGN, webhook, "Hook", Instant.EPOCH);
    }

    private DiscordPosts.Outcome post(DiscordPosts.Patience patience) {
        return posts.post(CAMPAIGN, WEBHOOK, HELLO, patience).join();
    }

    @Test
    void aMessageDiscordTakesIsPosted_atATimeTheDatabaseKeeps() {
        when(client.post(WEBHOOK, HELLO)).thenReturn(new DiscordClient.Taken(null));

        assertThat(post(DiscordPosts.Patience.NOW)).isEqualTo(new DiscordPosts.Outcome(true, null));

        verify(links).posted(CAMPAIGN, "123", "token-of-twenty-chars-x", Instant.parse("2026-12-11T20:00:00.123456Z"));
        assertThat(paused).isEmpty();
    }

    @Test
    void aWebhookThatIsGoneStopsThePosting_andTheGmsAreToldOnce() {
        when(client.post(WEBHOOK, HELLO)).thenReturn(new DiscordClient.Gone());
        when(links.stopped(eq(CAMPAIGN), eq("123"), anyString(), any(), eq(DiscordPosts.GONE))).thenReturn(1, 0);

        assertThat(post(DiscordPosts.Patience.LATER)).isEqualTo(new DiscordPosts.Outcome(false, DiscordPosts.GONE));
        assertThat(post(DiscordPosts.Patience.LATER).posted()).isFalse();

        verify(events).publishEvent(new DiscordChanged(CAMPAIGN));
    }

    @Test
    void aRefusalIsNotedForTheGm_andNotTriedAgain() {
        when(client.post(WEBHOOK, HELLO)).thenReturn(new DiscordClient.Refused("A forum."));

        assertThat(post(DiscordPosts.Patience.LATER)).isEqualTo(new DiscordPosts.Outcome(false, "A forum."));

        verify(client).post(WEBHOOK, HELLO);
        verify(links).failed(eq(CAMPAIGN), eq("123"), anyString(), any(), eq("A forum."));
    }

    @Test
    void tooManyMessagesWaitAsLongAsDiscordSays() {
        when(client.post(WEBHOOK, HELLO)).thenReturn(new DiscordClient.Wait(Duration.ofMillis(1500)),
                new DiscordClient.Taken(null));

        assertThat(post(DiscordPosts.Patience.NOW).posted()).isTrue();

        assertThat(paused).containsExactly(Duration.ofMillis(1500));
    }

    @Test
    void aWaitLongerThanTheMessagesPatienceDropsIt() {
        when(client.post(WEBHOOK, HELLO)).thenReturn(new DiscordClient.Wait(Duration.ofSeconds(20)));

        assertThat(post(DiscordPosts.Patience.NOW)).isEqualTo(new DiscordPosts.Outcome(false,
                DiscordPosts.NO_ANSWER));

        assertThat(paused).isEmpty();
        verify(links).failed(eq(CAMPAIGN), eq("123"), anyString(), any(), eq(DiscordPosts.NO_ANSWER));
    }

    @Test
    void whileDiscordDoesNotAnswerAMessageIsTriedAgainLaterAndLater() {
        when(client.post(WEBHOOK, HELLO)).thenReturn(new DiscordClient.NoAnswer(), new DiscordClient.NoAnswer(),
                new DiscordClient.NoAnswer(), new DiscordClient.Taken(null));

        assertThat(post(DiscordPosts.Patience.LATER).posted()).isTrue();

        assertThat(paused).containsExactly(Duration.ofSeconds(5), Duration.ofSeconds(15), Duration.ofSeconds(30));
    }

    @Test
    void untilItsPatienceRunsOut() {
        when(client.post(WEBHOOK, HELLO)).thenReturn(new DiscordClient.NoAnswer());

        assertThat(post(DiscordPosts.Patience.LATER)).isEqualTo(new DiscordPosts.Outcome(false,
                DiscordPosts.NO_ANSWER));
        // 5 + 15 + 30 + 60 + 60 + 60 + 60 seconds: the next minute would go past the five.
        assertThat(paused).hasSize(7);

        paused.clear();
        assertThat(post(DiscordPosts.Patience.NOW).posted()).isFalse();
        assertThat(paused).containsExactly(Duration.ofSeconds(5));
    }

    @Test
    void aMessageForAChannelDisconnectedOrChangedOnItsWayIsDropped() {
        when(links.findById(CAMPAIGN)).thenReturn(Optional.empty());
        assertThat(post(DiscordPosts.Patience.LATER)).isEqualTo(new DiscordPosts.Outcome(false,
                DiscordPosts.NOT_CONNECTED));

        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(link(new DiscordWebhook("123", "another-token-0000000",
                null))));
        assertThat(post(DiscordPosts.Patience.LATER).posted()).isFalse();

        DiscordLink stopped = link(WEBHOOK);
        stopped.setStoppedAt(Instant.EPOCH);
        when(links.findById(CAMPAIGN)).thenReturn(Optional.of(stopped));
        assertThat(post(DiscordPosts.Patience.LATER).posted()).isFalse();

        verifyNoInteractions(client);
        verify(links, never()).failed(any(), any(), any(), any(), any());
    }

    @Test
    void aCampaignsMessagesGoOneAfterAnother() throws Exception {
        DiscordPosts threaded = new DiscordPosts(client, links, events, clock, _ -> { },
                command -> Thread.ofVirtual().start(command));
        CountDownLatch firstAsked = new CountDownLatch(1);
        CountDownLatch firstMayGo = new CountDownLatch(1);
        List<String> sent = new java.util.concurrent.CopyOnWriteArrayList<>();
        when(client.post(any(), any())).thenAnswer(invocation -> {
            DiscordClient.Message message = invocation.getArgument(1);
            if (message.content().equals("first")) {
                firstAsked.countDown();
                assertThat(firstMayGo.await(5, TimeUnit.SECONDS)).isTrue();
            }
            sent.add(message.content());
            return new DiscordClient.Taken(null);
        });

        CompletableFuture<DiscordPosts.Outcome> first = threaded.post(CAMPAIGN, WEBHOOK,
                new DiscordClient.Message("first", null, null, null), DiscordPosts.Patience.LATER);
        assertThat(firstAsked.await(5, TimeUnit.SECONDS)).isTrue();
        CompletableFuture<DiscordPosts.Outcome> second = threaded.post(CAMPAIGN, WEBHOOK,
                new DiscordClient.Message("second", null, null, null), DiscordPosts.Patience.LATER);
        Thread.sleep(50);
        assertThat(second).isNotDone();
        firstMayGo.countDown();

        assertThat(second.get(5, TimeUnit.SECONDS).posted()).isTrue();
        assertThat(first).isCompleted();
        assertThat(sent).containsExactly("first", "second");
    }

    @Test
    void aFailureOfItsOwnIsNoAnswer_neverThrown() {
        when(client.post(WEBHOOK, HELLO)).thenThrow(new IllegalStateException("https://discord.com/api/webhooks/x"));

        assertThat(post(DiscordPosts.Patience.LATER)).isEqualTo(new DiscordPosts.Outcome(false,
                DiscordPosts.NO_ANSWER));
    }
}
