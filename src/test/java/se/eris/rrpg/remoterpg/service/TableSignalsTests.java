package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.TableSignalsDto;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Raised hands, in the order they went up, and who said they are away: each change tells everybody all of them. */
class TableSignalsTests {

    private final TableSignals signals = new TableSignals();
    private final UUID sessionId = UUID.randomUUID();
    private final ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final ParticipantPrincipal gwen = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);
    private final ParticipantPrincipal ari = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.PLAYER);

    /** The signals the event tells, which must be one of SIGNALS_CHANGED. */
    private static TableSignalsDto told(Optional<BoardEvent> event) {
        assertThat(event).isPresent();
        assertThat(event.get().type()).isEqualTo(EventType.SIGNALS_CHANGED);
        return event.get().signals();
    }

    private static void forbidden(Runnable change) {
        assertThatThrownBy(change::run).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Nested
    class Hands {

        @Test
        void handsGoUpInLine_theFirstRaisedFirst() {
            signals.raiseHand(gwen, sessionId, true);

            TableSignalsDto now = told(signals.raiseHand(ari, sessionId, true));

            assertThat(now.hands()).containsExactly(gwen.participantId(), ari.participantId());
            assertThat(now.away()).isEmpty();
            assertThat(signals.of(sessionId)).isEqualTo(now);
        }

        @Test
        void raisingAHandAlreadyUpKeepsItsPlace_andChangesNothing() {
            signals.raiseHand(gwen, sessionId, true);
            signals.raiseHand(ari, sessionId, true);

            assertThat(signals.raiseHand(gwen, sessionId, true)).isEmpty();
            assertThat(signals.of(sessionId).hands()).containsExactly(gwen.participantId(), ari.participantId());
        }

        @Test
        void aPlayerLowersTheirOwnHand_andTheNextMovesUp() {
            signals.raiseHand(gwen, sessionId, true);
            signals.raiseHand(ari, sessionId, true);

            assertThat(told(signals.raiseHand(gwen, sessionId, false)).hands()).containsExactly(ari.participantId());
            assertThat(told(signals.lowerHand(ari, sessionId, ari.participantId())).hands()).isEmpty();
            assertThat(signals.raiseHand(gwen, sessionId, false)).isEmpty();
        }

        @Test
        void aGmLowersAnybodysHand_orEveryHand() {
            signals.raiseHand(gwen, sessionId, true);
            signals.raiseHand(ari, sessionId, true);

            assertThat(told(signals.lowerHand(gm, sessionId, ari.participantId())).hands())
                    .containsExactly(gwen.participantId());
            signals.raiseHand(ari, sessionId, true);
            assertThat(told(signals.lowerHand(gm, sessionId, null)).hands()).isEmpty();
            assertThat(signals.lowerHand(gm, sessionId, null)).isEmpty();
        }

        @Test
        void aPlayerLowersNoOtherHand() {
            signals.raiseHand(gwen, sessionId, true);

            forbidden(() -> signals.lowerHand(ari, sessionId, gwen.participantId()));
            forbidden(() -> signals.lowerHand(ari, sessionId, null));
            assertThat(signals.of(sessionId).hands()).containsExactly(gwen.participantId());
        }
    }

    @Nested
    class Away {

        @Test
        void anyoneSaysTheyAreAway_andBack() {
            assertThat(told(signals.setAway(gwen, sessionId, true)).away()).containsExactly(gwen.participantId());
            assertThat(signals.isAway(sessionId, gwen.participantId())).isTrue();
            assertThat(signals.setAway(gwen, sessionId, true)).isEmpty();

            assertThat(told(signals.setAway(gwen, sessionId, false)).away()).isEmpty();
            assertThat(signals.isAway(sessionId, gwen.participantId())).isFalse();
            assertThat(signals.setAway(gwen, sessionId, false)).isEmpty();
        }

        /** Rolling, moving a token or ending a turn ends Away, without a word from them. */
        @Test
        void doingSomethingAtTheTableEndsAway() {
            signals.setAway(gwen, sessionId, true);
            signals.setAway(ari, sessionId, true);

            assertThat(told(signals.back(sessionId, gwen.participantId())).away())
                    .containsExactly(ari.participantId());
            assertThat(signals.back(sessionId, gwen.participantId())).isEmpty();
        }
    }

    @Test
    void someoneGoneLowersTheirHand_andIsNoLongerAway() {
        signals.raiseHand(gwen, sessionId, true);
        signals.setAway(gwen, sessionId, true);
        signals.raiseHand(ari, sessionId, true);

        TableSignalsDto now = told(signals.gone(sessionId, gwen.participantId()));

        assertThat(now).isEqualTo(new TableSignalsDto(List.of(), List.of(ari.participantId())));
        assertThat(signals.gone(sessionId, gwen.participantId())).isEmpty();
    }

    @Test
    void someoneRemovedIsForgotten() {
        signals.raiseHand(gwen, sessionId, true);
        signals.setAway(gwen, sessionId, true);

        signals.forget(sessionId, gwen.participantId());

        assertThat(signals.of(sessionId)).isEqualTo(TableSignalsDto.NONE);
    }

    /** A campaign with nobody away and no hand up keeps nothing, so campaigns no longer played do not pile up. */
    @Test
    void aCampaignWithNoSignalsIsForgotten() {
        signals.raiseHand(gwen, sessionId, true);
        assertThat(signals.campaignsKept()).isOne();

        signals.raiseHand(gwen, sessionId, false);
        assertThat(signals.campaignsKept()).isZero();

        signals.back(sessionId, ari.participantId());
        assertThat(signals.campaignsKept()).isZero();

        signals.setAway(ari, sessionId, true);
        signals.forgetCampaign(sessionId);
        assertThat(signals.campaignsKept()).isZero();
        assertThat(signals.isAway(sessionId, ari.participantId())).isFalse();
    }

    @Test
    void onlyTheCampaignsMembersHaveSignalsThere() {
        ParticipantPrincipal stranger = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);

        forbidden(() -> signals.raiseHand(stranger, sessionId, true));
        forbidden(() -> signals.setAway(stranger, sessionId, true));
        forbidden(() -> signals.lowerHand(stranger, sessionId, null));
        assertThat(signals.of(sessionId)).isEqualTo(TableSignalsDto.NONE);
    }
}
