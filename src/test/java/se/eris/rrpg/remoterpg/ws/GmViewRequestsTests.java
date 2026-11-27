package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.GmView;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.FogService;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Players ask to follow the game master's view; the GM's answer reaches exactly those who asked. */
class GmViewRequestsTests {

    private final FogService fog = mock(FogService.class);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final AtomicLong now = new AtomicLong(1_000_000);
    private final GmViewRequests requests = new GmViewRequests(fog, publisher, now::get);

    private final UUID campaign = UUID.randomUUID();
    private final UUID revealedMap = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.GM);
    private final ParticipantPrincipal asker = player(campaign);
    private final ParticipantPrincipal otherAsker = player(campaign);

    GmViewRequestsTests() {
        when(fog.isRevealedIn(campaign, revealedMap)).thenReturn(true);
    }

    private static ParticipantPrincipal player(UUID campaign) {
        return new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.PLAYER);
    }

    private static GmView view(UUID mapId) {
        return new GmView(mapId, 12, 34, 1.5);
    }

    /** The shared views each participant got on their private queue. */
    private ArgumentCaptor<BoardEvent> sharedWith(ParticipantPrincipal participant, int times) {
        ArgumentCaptor<BoardEvent> events = ArgumentCaptor.forClass(BoardEvent.class);
        verify(publisher, times(times)).gmViewTo(eq(participant.participantId()), events.capture());
        return events;
    }

    @Nested
    class Asking {

        @Test
        void aPlayersAskReachesTheGameMaster() {
            requests.request(asker, campaign);

            ArgumentCaptor<BoardEvent> nudge = ArgumentCaptor.forClass(BoardEvent.class);
            verify(publisher).toGm(eq(campaign), nudge.capture());
            assertThat(nudge.getValue().type()).isEqualTo(EventType.GM_VIEW_REQUEST);
        }

        @Test
        void anAskForAnotherCampaignIsRefused() {
            assertThatThrownBy(() -> requests.request(player(UUID.randomUUID()), campaign))
                    .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                        assertThat(e.getStatusCode().value()).isEqualTo(403);
                        assertThat(e.getReason()).isEqualTo("Not a participant of this session");
                    });
            verify(publisher, never()).toGm(any(), any());
            assertThat(requests.campaignsWaiting()).isZero();
        }

        @Test
        void theGameMasterIsNudgedAtMostOnceASecondPerCampaign_yetEveryAskerIsRemembered() {
            requests.request(asker, campaign);
            now.addAndGet(GmViewRequests.REQUEST_INTERVAL_MS - 1);
            requests.request(otherAsker, campaign);
            UUID elsewhere = UUID.randomUUID();
            requests.request(player(elsewhere), elsewhere);

            verify(publisher, times(1)).toGm(eq(campaign), any());
            verify(publisher, times(1)).toGm(eq(elsewhere), any());

            requests.share(gm, campaign, view(revealedMap));
            sharedWith(asker, 1);
            sharedWith(otherAsker, 1);

            now.addAndGet(1);
            requests.request(asker, campaign);
            verify(publisher, times(2)).toGm(eq(campaign), any());
        }
    }

    @Nested
    class Sharing {

        @Test
        void theViewGoesOnlyToThoseWhoAsked_once() {
            ParticipantPrincipal bystander = player(campaign);
            requests.request(asker, campaign);
            requests.request(otherAsker, campaign);

            requests.share(gm, campaign, view(revealedMap));

            assertThat(sharedWith(asker, 1).getValue().gmView()).isEqualTo(view(revealedMap));
            sharedWith(otherAsker, 1);
            verify(publisher, never()).gmViewTo(eq(bystander.participantId()), any());

            requests.share(gm, campaign, view(revealedMap));
            sharedWith(asker, 1); // answered already: nobody waits now
        }

        @Test
        void aViewOfAMapThePlayersMayNotSeeLeavesTheAskersWaiting() {
            UUID hiddenMap = UUID.randomUUID(); // or one of another campaign: not revealed in this one
            requests.request(asker, campaign);

            requests.share(gm, campaign, view(hiddenMap));
            requests.share(gm, campaign, view(null));
            verify(publisher, never()).gmViewTo(any(), any());

            requests.share(gm, campaign, view(revealedMap));
            assertThat(sharedWith(asker, 1).getValue().gmView().mapId()).isEqualTo(revealedMap);
        }

        @Test
        void onlyTheCampaignsGameMasterShares() {
            requests.request(asker, campaign);
            ParticipantPrincipal otherGm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);

            for (ParticipantPrincipal notTheGm : new ParticipantPrincipal[] {otherAsker, otherGm}) {
                assertThatThrownBy(() -> requests.share(notTheGm, campaign, view(revealedMap)))
                        .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                            assertThat(e.getStatusCode().value()).isEqualTo(403);
                            assertThat(e.getReason()).isEqualTo("Only the game master can share their view");
                        });
            }
            verify(publisher, never()).gmViewTo(any(), any());
            assertThat(requests.campaignsWaiting()).isOne();
        }
    }

    @Nested
    class Forgetting {

        @Test
        void askersOfAViewNeverSharedAreForgottenAfterAMinute() {
            requests.request(asker, campaign);
            now.addAndGet(GmViewRequests.FORGET_AFTER_MS);
            requests.forget();
            assertThat(requests.campaignsWaiting()).as("asked a minute ago, to the millisecond").isOne();

            now.addAndGet(1);
            requests.forget();
            assertThat(requests.campaignsWaiting()).isZero();

            requests.share(gm, campaign, view(revealedMap));
            verify(publisher, never()).gmViewTo(any(), any());
        }

        @Test
        void aCampaignAskedInLatelyKeepsItsAskers() {
            requests.request(asker, campaign);
            now.addAndGet(GmViewRequests.FORGET_AFTER_MS / 2);
            UUID elsewhere = UUID.randomUUID();
            ParticipantPrincipal lateAsker = player(elsewhere);
            requests.request(lateAsker, elsewhere);
            now.addAndGet(GmViewRequests.FORGET_AFTER_MS / 2 + 1);

            requests.forget();

            assertThat(requests.campaignsWaiting()).isOne();
            UUID shown = UUID.randomUUID();
            when(fog.isRevealedIn(elsewhere, shown)).thenReturn(true);
            requests.share(new ParticipantPrincipal(UUID.randomUUID(), elsewhere, Role.GM), elsewhere, view(shown));
            sharedWith(lateAsker, 1);
        }
    }
}
