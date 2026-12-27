package se.eris.rrpg.remoterpg.ws;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.security.BrowserLogins;

import java.util.Set;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The boards of a login that is gone from its session close, once it is found gone twice in a row. */
class LoginsEndedTests {

    private static final UUID PLACE = UUID.randomUUID();
    private static final UUID STAYING = UUID.randomUUID();

    private final ParticipantSockets sockets = mock(ParticipantSockets.class);
    private final BrowserLogins logins = mock(BrowserLogins.class);
    private final LoginsEnded ended = new LoginsEnded(sockets, logins);

    LoginsEndedTests() {
        when(sockets.openLogins()).thenReturn(Set.of(new ParticipantSockets.OpenLogin("browser", PLACE),
                new ParticipantSockets.OpenLogin("browser", STAYING)));
        when(logins.holds("browser", STAYING)).thenReturn(true);
    }

    @Test
    void aLoginGoneTwiceInARowClosesItsBoards_andNoOther() {
        ended.sweep();
        verify(sockets, never()).closeLogin(any(), any());

        ended.sweep();
        verify(sockets).closeLogin("browser", PLACE);
        verify(sockets, never()).closeLogin("browser", STAYING);
    }

    @Test
    void oneThatIsThereAgainStays() {
        ended.sweep();
        when(logins.holds("browser", PLACE)).thenReturn(true);
        ended.sweep();
        when(logins.holds("browser", PLACE)).thenReturn(false);
        ended.sweep();

        verify(sockets, never()).closeLogin(any(), any());
    }

    @Test
    void aDatabaseThatFailsClosesNone() {
        when(logins.holds("browser", PLACE)).thenThrow(new IllegalStateException("The database is away"));

        ended.sweep();
        ended.sweep();

        verify(sockets, never()).closeLogin(any(), any());
    }
}
