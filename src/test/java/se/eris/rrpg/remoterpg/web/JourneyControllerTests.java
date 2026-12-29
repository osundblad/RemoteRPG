package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentMatchers;
import org.mockito.InOrder;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.TravelWay;
import se.eris.rrpg.remoterpg.dto.EncounterDto;
import se.eris.rrpg.remoterpg.dto.RollDto;
import se.eris.rrpg.remoterpg.dto.TravelCommand;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.LetIn;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.HeavyWorkProbe;
import se.eris.rrpg.remoterpg.service.Journeys;
import se.eris.rrpg.remoterpg.service.TravelEncounters;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.CommandThrottles;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** What the party meets is rolled without the campaign's turn, which only its line in the Dice log takes. */
class JourneyControllerTests {

    private static final TravelCommand ROUTE = new TravelCommand(List.of(1), TravelWay.FOOT, null);

    private final UUID sessionId = UUID.randomUUID();
    private final UUID mapId = UUID.randomUUID();
    private final GeneratorUser gm =
            new GeneratorUser(new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM), null);
    private final MockHttpServletRequest request = new MockHttpServletRequest();
    private final TravelEncounters encounters = mock(TravelEncounters.class);
    private final DiceRolls dice = mock(DiceRolls.class);
    private final PlayState state = mock(PlayState.class);
    private final LetIn letIn = mock(LetIn.class);
    private final JourneyController controller = new JourneyController(mock(BoardEventPublisher.class),
            mock(Journeys.class), dice, mock(CommandThrottles.class), encounters,
            HeavyWorkProbe.heavyWork(Duration.ZERO), state, letIn);

    @BeforeEach
    void setUp() {
        doAnswer(asked -> {
            asked.<Consumer<Object>>getArgument(2).accept(asked.<Supplier<Object>>getArgument(1).get());
            return null;
        }).when(state).inCampaignTurn(any(), ArgumentMatchers.<Supplier<Object>>any(), any());
    }

    private void meets(EncounterDto... met) {
        when(encounters.roll(gm.actor(), sessionId, mapId, ROUTE)).thenReturn(List.of(met));
    }

    @Test
    void theTurnIsTakenOnceAllIsRolled_andTheGmIsCheckedInIt() {
        meets(new EncounterDto(1, "5 wolves", null));
        when(dice.note(any(), any(), any(), anyInt(), anyInt(), any()))
                .thenReturn(new DiceRolls.NoteLine(mock(RollDto.class), 0));

        assertThat(controller.encounters(sessionId, mapId, ROUTE, gm, request)).hasSize(1);

        InOrder order = inOrder(encounters, state, letIn, dice);
        order.verify(encounters).roll(gm.actor(), sessionId, mapId, ROUTE);
        order.verify(state).inCampaignTurn(eq(sessionId), any(), any());
        order.verify(letIn).require(request);
        order.verify(dice).note(eq(sessionId), any(), any(), anyInt(), anyInt(),
                any());
    }

    /** Their role may be taken away while the tables are rolled, or while they wait for the turn. */
    @Test
    void whoIsNoGmAnyMoreWritesNoLineAndIsToldNothing() {
        meets(new EncounterDto(1, "5 wolves", null));
        doThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not logged in")).when(letIn).require(request);

        refused(() -> controller.encounters(sessionId, mapId, ROUTE, gm, request), HttpStatus.UNAUTHORIZED,
                "Not logged in");

        verifyNoInteractions(dice);
    }

    @Test
    void withNothingMetNobodyWaitsForTheTurn() {
        meets();

        assertThat(controller.encounters(sessionId, mapId, ROUTE, gm, request)).isEmpty();

        verifyNoInteractions(state, dice);
    }
}
