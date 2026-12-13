package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.CampaignRules;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.SafetyCardDto;
import se.eris.rrpg.remoterpg.dto.SafetyCardKind;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import tools.jackson.databind.json.JsonMapper;

import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The safety card: anyone asks the table to skip, pause or take back what is happening, and nothing says who; a GM
 * gets it; one person cannot play the same card over and over.
 */
class SafetyCardsTests {

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final SafetyCards cards = new SafetyCards(sessions, now::get);
    private final GameSession campaign = new GameSession("Tomb", "TOMB");
    private final UUID sessionId = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final ParticipantPrincipal gwen = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);
    private final ParticipantPrincipal ari = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);

    @BeforeEach
    void setUp() {
        when(sessions.require(sessionId)).thenReturn(campaign);
    }

    /** The card the event tells, which must be of the type. */
    private static SafetyCardDto card(Optional<BoardEvent> event, EventType type) {
        assertThat(event).isPresent();
        assertThat(event.get().type()).isEqualTo(type);
        return event.get().safetyCard();
    }

    private static SafetyCardDto played(Optional<BoardEvent> event) {
        return card(event, EventType.SAFETY_CARD);
    }

    private static void refused(Runnable change, HttpStatus status) {
        assertThatThrownBy(change::run).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(status));
    }

    @Nested
    class Playing {

        @Test
        void aCardSaysWhatItAsksFor() {
            SafetyCardDto card = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));

            assertThat(card.kind()).isEqualTo(SafetyCardKind.SKIP);
            assertThat(card.id()).isNotNull();
        }

        /** Not in any field, as the clients get it: the event as JSON has no trace of who played the card. */
        @Test
        void aCardNeverSaysWhoPlayedIt() {
            BoardEvent event = cards.play(gwen, sessionId, SafetyCardKind.PAUSE).orElseThrow();

            String json = JsonMapper.builder().build().writeValueAsString(event);

            assertThat(json).doesNotContain(gwen.participantId().toString())
                    .contains("\"kind\":\"PAUSE\"");
            assertThat(event.participant()).isNull();
        }

        @Test
        void theSamePersonPlayingTheSameCardAgainSoonIsDropped_andLaterShowsItAgain() {
            SafetyCardDto first = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));
            now.addAndGet(SafetyCards.AGAIN_AFTER_MS - 1);

            assertThat(cards.play(gwen, sessionId, SafetyCardKind.SKIP)).isEmpty();

            now.addAndGet(1);
            assertThat(played(cards.play(gwen, sessionId, SafetyCardKind.SKIP))).isEqualTo(first);
        }

        /** One card of a kind is open at a time: played again by someone else, it is shown again, with its id. */
        @Test
        void anotherPlayingTheCardOpenShowsItAgain() {
            SafetyCardDto first = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));

            assertThat(played(cards.play(ari, sessionId, SafetyCardKind.SKIP))).isEqualTo(first);
            assertThat(cards.visibleTo(gm, sessionId)).containsExactly(first);
        }

        @Test
        void aCardOfAnotherKindIsACardOfItsOwn() {
            SafetyCardDto skip = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));

            SafetyCardDto pause = played(cards.play(gwen, sessionId, SafetyCardKind.PAUSE));

            assertThat(pause.id()).isNotEqualTo(skip.id());
            assertThat(cards.visibleTo(gm, sessionId)).containsExactly(skip, pause);
        }

        @Test
        void aGmPlaysItToo() {
            assertThat(played(cards.play(gm, sessionId, SafetyCardKind.REWIND)).kind())
                    .isEqualTo(SafetyCardKind.REWIND);
        }

        @Test
        void withTheSafetyCardTurnedOffNothingIsPlayed() {
            campaign.setRules(CampaignRules.DEFAULT.withSafetyCard(false));

            assertThat(cards.play(gwen, sessionId, SafetyCardKind.SKIP)).isEmpty();
            assertThat(cards.visibleTo(gm, sessionId)).isEmpty();
        }

        @Test
        void aCardIsOfAKind_andOnlyInTheCampaignOfThePlayer() {
            refused(() -> cards.play(gwen, sessionId, null), HttpStatus.BAD_REQUEST);
            ParticipantPrincipal stranger = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(),
                    Role.PLAYER);
            refused(() -> cards.play(stranger, sessionId, SafetyCardKind.SKIP), HttpStatus.FORBIDDEN);
        }
    }

    @Nested
    class GotIt {

        @Test
        void aGmGetsTheCard_andItGoesForEveryGm() {
            SafetyCardDto card = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));

            assertThat(card(cards.got(gm, sessionId, card.id()), EventType.SAFETY_CARD_DONE)).isEqualTo(card);

            assertThat(cards.visibleTo(gm, sessionId)).isEmpty();
            assertThat(cards.got(gm, sessionId, card.id())).isEmpty();
        }

        @Test
        void aCardGotIsPlayedAnewNextTime() {
            SafetyCardDto first = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));
            cards.got(gm, sessionId, first.id());

            SafetyCardDto next = played(cards.play(ari, sessionId, SafetyCardKind.SKIP));

            assertThat(next.id()).isNotEqualTo(first.id());
        }

        @Test
        void onlyAGmGetsIt() {
            SafetyCardDto card = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));

            refused(() -> cards.got(ari, sessionId, card.id()), HttpStatus.FORBIDDEN);
            assertThat(cards.visibleTo(gm, sessionId)).containsExactly(card);
        }

        @Test
        void aCardNotOpenIsNothingToGet() {
            assertThat(cards.got(gm, sessionId, UUID.randomUUID())).isEmpty();
            cards.play(gwen, sessionId, SafetyCardKind.PAUSE);
            assertThat(cards.got(gm, sessionId, UUID.randomUUID())).isEmpty();
        }
    }

    /** What the board loaded shows: a GM every card no GM got yet, a player those played a moment ago. */
    @Test
    void aGmLoadingTheBoardGetsEveryOpenCard_aPlayerTheRecentOnes() {
        SafetyCardDto old = played(cards.play(gwen, sessionId, SafetyCardKind.PAUSE));
        now.addAndGet(SafetyCards.PLAYERS_SEE_MS);
        SafetyCardDto recent = played(cards.play(ari, sessionId, SafetyCardKind.SKIP));

        assertThat(cards.visibleTo(gm, sessionId)).containsExactly(old, recent);
        assertThat(cards.visibleTo(gwen, sessionId)).containsExactly(recent);
        assertThat(cards.visibleTo(gm, UUID.randomUUID())).isEmpty();
    }

    @Nested
    class Forgetting {

        @Test
        void whoPlayedWhatIsForgottenOnceTheyMayPlayItAgain() {
            cards.play(gwen, sessionId, SafetyCardKind.SKIP);
            now.addAndGet(SafetyCards.AGAIN_AFTER_MS - 1);
            cards.forgetOld();
            assertThat(cards.remembered()).isOne();

            now.addAndGet(1);
            cards.forgetOld();

            assertThat(cards.remembered()).isZero();
        }

        @Test
        void aCardNoGmGotIsForgottenAfterAnHour() {
            SafetyCardDto card = played(cards.play(gwen, sessionId, SafetyCardKind.SKIP));
            now.addAndGet(SafetyCards.KEPT_MS - 1);
            cards.forgetOld();
            assertThat(cards.visibleTo(gm, sessionId)).containsExactly(card);

            now.addAndGet(1);
            cards.forgetOld();

            assertThat(cards.visibleTo(gm, sessionId)).isEmpty();
            assertThat(cards.got(gm, sessionId, card.id())).isEmpty();
        }

        @Test
        void aDeletedCampaignsCardsAreForgotten() {
            cards.play(gwen, sessionId, SafetyCardKind.SKIP);

            cards.forgetCampaign(sessionId);

            assertThat(cards.visibleTo(gm, sessionId)).isEmpty();
        }
    }
}
