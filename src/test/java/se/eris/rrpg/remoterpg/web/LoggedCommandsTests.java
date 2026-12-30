package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignResources;
import se.eris.rrpg.remoterpg.service.CharacterSheets;
import se.eris.rrpg.remoterpg.service.ClockCommands;
import se.eris.rrpg.remoterpg.service.DiceRolls;
import se.eris.rrpg.remoterpg.service.Rests;
import se.eris.rrpg.remoterpg.service.TimeKeeper;
import se.eris.rrpg.remoterpg.service.TokenCommands;
import se.eris.rrpg.remoterpg.ws.BoardEventPublisher;
import se.eris.rrpg.remoterpg.ws.CommandThrottles;

import java.util.List;
import java.util.UUID;
import java.util.function.BiConsumer;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** What adds a line to the Dice log over HTTP is refused, before anything is changed, when it comes too fast. */
class LoggedCommandsTests {

    private final UUID sessionId = UUID.randomUUID();
    private final ParticipantPrincipal actor = new ParticipantPrincipal(UUID.randomUUID(), sessionId, Role.GM);
    private final BoardEventPublisher publisher = mock(BoardEventPublisher.class);
    private final ClockCommands clocks = mock(ClockCommands.class);
    private final CharacterSheets sheets = mock(CharacterSheets.class);
    private final Rests rests = mock(Rests.class);
    private final TimeKeeper time = mock(TimeKeeper.class);
    private final DiceRolls dice = mock(DiceRolls.class);
    private final CommandThrottles throttles = mock(CommandThrottles.class);

    static List<BiConsumer<LoggedCommandsTests, UUID>> commands() {
        return List.of(
                (t, id) -> new ClockController(t.publisher, t.clocks, t.dice, t.throttles)
                        .fill(t.sessionId, id, null, t.actor),
                (t, id) -> t.resources().setResource(t.sessionId, id, null, t.actor),
                (t, _) -> t.resources().rest(t.sessionId, null, t.actor),
                (t, _) -> new TimeController(t.publisher, t.time, mock(TokenCommands.class), t.dice, t.throttles)
                        .move(t.sessionId, null, t.actor),
                (t, _) -> new TimeController(t.publisher, t.time, mock(TokenCommands.class), t.dice, t.throttles)
                        .update(t.sessionId, null, t.actor));
    }

    private ResourceController resources() {
        return new ResourceController(publisher, mock(CampaignResources.class), sheets, rests, dice, throttles);
    }

    @ParameterizedTest
    @MethodSource("commands")
    void tooFastItIsRefused_andNothingIsChanged(BiConsumer<LoggedCommandsTests, UUID> command) {
        doThrow(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Too many")).when(throttles)
                .logged(any());

        refused(() -> command.accept(this, UUID.randomUUID()), HttpStatus.TOO_MANY_REQUESTS, "Too many");

        verifyNoInteractions(clocks, sheets, rests, time, dice, publisher);
    }
}
