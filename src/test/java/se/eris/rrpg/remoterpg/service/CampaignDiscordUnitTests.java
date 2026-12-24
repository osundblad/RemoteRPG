package se.eris.rrpg.remoterpg.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.DiscordLink;
import se.eris.rrpg.remoterpg.domain.DiscordOptions;
import se.eris.rrpg.remoterpg.domain.DiscordWebhook;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.DiscordSettingsDto;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.repository.DiscordLinkRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

/**
 * The campaigns' Discord channels on servers set up otherwise than the tests' (see DiscordTests for the rest): one with
 * Discord turned off, and ones that know their public address, or are told a blank one.
 */
class CampaignDiscordUnitTests {

    private final UUID sessionId = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final DiscordWebhook webhook = DiscordWebhook.parse(
            "https://discord.com/api/webhooks/123/abcdefghijklmnopqrstuvwxyz").orElseThrow();
    private final DiscordLinkRepository links = mock(DiscordLinkRepository.class);
    private final PlayState state = mock(PlayState.class);
    private final DiscordPosts posts = mock(DiscordPosts.class);
    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final ParticipantRepository participants = mock(ParticipantRepository.class);

    private CampaignDiscord discord(boolean available, String publicUrl) {
        return new CampaignDiscord(available, publicUrl, links, new DiscordChannels(links, state),
                mock(DiscordClient.class), posts, sessions,
                participants, mock(UserIdentityRepository.class), mock(PresenceTracker.class),
                mock(ApplicationEventPublisher.class), Clock.fixed(Instant.EPOCH, ZoneOffset.UTC), Runnable::run);
    }

    private static HandoutDto toAll() {
        return new HandoutDto(UUID.randomUUID(), "Letter", "", "", null, true, true, List.of(), Instant.EPOCH, null, false);
    }

    /** The handout's message, the campaign's channel connected. */
    private DiscordClient.Message handoutPosted(String publicUrl) {
        when(sessions.require(sessionId)).thenReturn(new GameSession("The Haunted Keep", "CODE1234"));
        when(links.findById(sessionId)).thenReturn(Optional.of(new DiscordLink(sessionId, webhook, "Hook",
                Instant.EPOCH)));
        when(posts.post(eq(sessionId), eq(webhook), any(), any())).thenReturn(new CompletableFuture<>());

        discord(true, publicUrl).handoutOpened(sessionId, toAll());

        ArgumentCaptor<DiscordClient.Message> message = ArgumentCaptor.forClass(DiscordClient.Message.class);
        verify(posts).post(eq(sessionId), eq(webhook), message.capture(), eq(DiscordPosts.Patience.LATER));
        return message.getValue();
    }

    @Nested
    class TurnedOff {

        private final CampaignDiscord discord = discord(false, "https://rpg.example");

        @Test
        void theGmIsToldItIsNotThere_withNothingAsked() {
            DiscordSettingsDto settings = discord.settings(gm, sessionId);

            assertThat(discord.available()).isFalse();
            assertThat(settings.available()).isFalse();
            assertThat(settings.connected()).isFalse();
            assertThat(settings.options()).isEqualTo(DiscordOptions.DEFAULT);
            verifyNoInteractions(links, sessions, participants);
        }

        @Test
        void nothingIsConnectedOrPosted() {
            String link = "https://discord.com/api/webhooks/123/abcdefghijklmnopqrstuvwxyz";

            for (Runnable refused : List.<Runnable>of(() -> discord.connect(gm, sessionId, link),
                    () -> discord.test(gm, sessionId), () -> discord.announce(gm, sessionId))) {
                assertThatThrownBy(refused::run).isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
                    assertThat(e.getReason()).isEqualTo(CampaignDiscord.TURNED_OFF);
                });
            }
            discord.handoutOpened(sessionId, toAll());
            assertThat(discord.postsTurns(sessionId)).isFalse();
            verifyNoInteractions(links, posts);
        }
    }

    /** The answer may be lost after the row went: nothing is posted to the channel on the chance that it is there. */
    @Test
    void whenItIsNotKnownWhetherTheChannelWasDisconnected_itIsReadAgain() {
        CampaignDiscord discord = discord(true, null);
        doAnswer(invocation -> {
            invocation.<Runnable>getArgument(0).run();
            return null;
        }).when(state).afterCommit(any());
        when(links.findById(sessionId)).thenReturn(Optional.of(new DiscordLink(sessionId, webhook, "Hook",
                Instant.EPOCH)));
        discord.handoutOpened(sessionId, toAll());
        when(links.existsById(sessionId)).thenReturn(true);
        when(links.findById(sessionId)).thenReturn(Optional.empty());
        doThrow(new IllegalStateException("no answer")).when(links).deleteById(sessionId);

        assertThatThrownBy(() -> discord.disconnect(gm, sessionId)).isInstanceOf(IllegalStateException.class);

        discord.handoutOpened(sessionId, toAll());
        verify(links, times(2)).findById(sessionId);
    }

    /** As when the game master tries again after that. */
    @Test
    void disconnectingAChannelThatIsGoneAlready_itIsReadAgain() {
        CampaignDiscord discord = discord(true, null);
        doAnswer(invocation -> {
            invocation.<Runnable>getArgument(0).run();
            return null;
        }).when(state).afterCommit(any());
        when(links.findById(sessionId)).thenReturn(Optional.of(new DiscordLink(sessionId, webhook, "Hook",
                Instant.EPOCH)));
        when(sessions.require(sessionId)).thenReturn(new GameSession("Hidden Sands", "ABC123"));
        discord.handoutOpened(sessionId, toAll());
        when(links.findById(sessionId)).thenReturn(Optional.empty());

        discord.disconnect(gm, sessionId);

        clearInvocations(posts);
        discord.handoutOpened(sessionId, toAll());
        verifyNoInteractions(posts);
        verify(links, never()).deleteById(any());
    }

    @Test
    void messagesLinkToTheGame_postedWithItsPicture_underTheCampaignsName() {
        DiscordClient.Message message = handoutPosted(" https://rpg.example// ");

        assertThat(message.content()).isEqualTo("📜 New handout: **Letter**. Read it in the game: https://rpg.example");
        assertThat(message.avatarUrl()).isEqualTo("https://rpg.example/logo-512.png");
        assertThat(message.username()).isEqualTo("The Haunted Keep");
    }

    @Test
    void withoutAPublicAddressMessagesHaveNoLink_norPicture() {
        DiscordClient.Message message = handoutPosted(null);

        assertThat(message.content()).isEqualTo("📜 New handout: **Letter**.");
        assertThat(message.avatarUrl()).isNull();
    }

    @Test
    void aBlankPublicAddressIsNone() {
        assertThat(handoutPosted("  ").avatarUrl()).isNull();
    }

    @Test
    void aHandoutThatCouldNotBeLookedAtIsLeftOut_holdingUpNothing() {
        when(links.findById(sessionId)).thenThrow(new IllegalStateException("database gone"));

        discord(true, "https://rpg.example").handoutOpened(sessionId, toAll());

        verifyNoInteractions(posts);
    }
}
