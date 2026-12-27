package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.TravelChange;
import se.eris.rrpg.remoterpg.service.TravelSuggestions;
import se.eris.rrpg.remoterpg.service.TravelSuggestions.OnMap;
import se.eris.rrpg.remoterpg.store.CampaignOrder;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** The routes suggested too long ago leave the open boards too. */
class OldSuggestionsTests {

    private final TravelSuggestions suggestions = mock(TravelSuggestions.class);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final CampaignOrder order = new CampaignOrder();
    private final OldSuggestions old = new OldSuggestions(suggestions, publisher, order, Runnable::run);

    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final UUID alice = UUID.randomUUID();

    @BeforeEach
    void oneIsOld() {
        when(suggestions.withOld()).thenReturn(List.of(new OnMap(sessionId, mapId)));
        when(suggestions.removeOld(mapId)).thenReturn(List.of(alice));
    }

    @Test
    void everybodyIsToldWhoseIsGone() {
        old.sweep();

        ArgumentCaptor<BoardEvent> sent = ArgumentCaptor.forClass(BoardEvent.class);
        verify(publisher).publish(eq(sessionId), sent.capture());
        TravelChange gone = TravelChange.builder().suggestionsGone(List.of(alice)).build();
        assertThat(sent.getValue().type()).isEqualTo(EventType.TRAVEL_CHANGED);
        assertThat(sent.getValue().mapId()).isEqualTo(mapId);
        assertThat(sent.getValue().travelChange()).isEqualTo(gone);
        assertThat(sent.getValue().playersTravelChange()).isEqualTo(gone);
        assertThat(order.remembered()).as("the turn is over").isZero();
    }

    /** Telling them may wait for the database, which the thread of every scheduled task does not. */
    @Test
    void theSweepLeavesTheTellingToAnotherThread() {
        List<Runnable> left = new ArrayList<>();
        OldSuggestions sweeping = new OldSuggestions(suggestions, publisher, order, left::add);

        sweeping.sweep();

        verify(suggestions, never()).removeOld(any());
        verifyNoInteractions(publisher);

        left.getFirst().run();
        verify(publisher).publish(eq(sessionId), any());

        when(suggestions.withOld()).thenReturn(List.of());
        sweeping.sweep();
        assertThat(left).as("nothing to do, no thread").hasSize(1);
    }

    @Test
    void nothingIsSentWhenNoneWasLeftToLetGoOf() {
        when(suggestions.removeOld(mapId)).thenReturn(List.of());

        old.sweep();

        verifyNoInteractions(publisher);
    }

    @Test
    void whileSomebodyElseHasTheCampaignsTurnItsRoutesWait() throws Exception {
        Thread holder = Thread.ofPlatform().start(() -> order.lock(sessionId));
        holder.join();

        old.sweep();

        verify(suggestions, never()).removeOld(any());
        verifyNoInteractions(publisher);
    }

    @Test
    void oneCampaignsTroubleKeepsNoOtherWaiting() {
        UUID other = UUID.randomUUID();
        UUID otherMap = UUID.randomUUID();
        when(suggestions.withOld()).thenReturn(List.of(new OnMap(sessionId, mapId), new OnMap(other, otherMap)));
        when(suggestions.removeOld(otherMap)).thenReturn(List.of(alice));
        doThrow(new IllegalStateException("no connection")).when(publisher)
                .publish(eq(sessionId), any());

        old.sweep();

        verify(publisher).publish(eq(other), any());
        assertThat(order.remembered()).isZero();
    }
}
