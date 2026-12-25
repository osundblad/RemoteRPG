package se.eris.rrpg.remoterpg.web;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.security.Authorization;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.TelegramMessages;
import se.eris.rrpg.remoterpg.service.TelegramMessages.Sent;
import se.eris.rrpg.remoterpg.service.UserSettingsService;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.service.Users.OnTelegram;

import java.security.Principal;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Where an admin's test message goes; the rest is in {@code AdminMessagesHttpTests}. */
class AdminMessagesControllerTests {

    private final UserAccess access = mock(UserAccess.class);
    private final Users users = mock(Users.class);
    private final TelegramMessages telegram = mock(TelegramMessages.class);
    private final Principal principal = mock(Principal.class);
    private final HttpServletRequest request = mock(HttpServletRequest.class);
    private final UUID me = UUID.randomUUID();
    private long millis = 5;
    private final AdminMessagesController controller = new AdminMessagesController(mock(Authorization.class), access,
            users, mock(UserSettingsService.class), telegram, () -> millis);

    @BeforeEach
    void signedIn() {
        when(access.currentUserId(request)).thenReturn(Optional.of(me));
    }

    @Test
    void theTestMessageGoesToTheAdminsOwnChat_andSaysWhatBecameOfIt() {
        when(users.onTelegram(me)).thenReturn(new OnTelegram("4711", false));
        when(telegram.sendOnce("4711", AdminMessagesController.TEST))
                .thenReturn(CompletableFuture.completedFuture(Sent.REFUSED));

        assertThat(controller.test(principal, request).sent()).isEqualTo(Sent.REFUSED);
    }

    /** The bot's other messages, to every admin and user, must not wait for one admin's many tests. */
    @Test
    void anAdminSendsOneTestMessageInTenSeconds() {
        UUID other = UUID.randomUUID();
        when(users.onTelegram(me)).thenReturn(new OnTelegram("4711", true));
        when(users.onTelegram(other)).thenReturn(new OnTelegram("4712", true));
        when(telegram.sendOnce(anyString(), anyString())).thenReturn(CompletableFuture.completedFuture(Sent.TAKEN));

        controller.test(principal, request);
        for (long wait : new long[]{0, 5_000, 4_999}) {
            millis += wait;
            assertThatThrownBy(() -> controller.test(principal, request))
                    .isInstanceOfSatisfying(ResponseStatusException.class,
                            e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        }
        verify(telegram, times(1)).sendOnce(anyString(), anyString());

        millis++;
        assertThat(controller.test(principal, request).sent()).isEqualTo(Sent.TAKEN);
        when(access.currentUserId(request)).thenReturn(Optional.of(other));
        assertThat(controller.test(principal, request).sent()).isEqualTo(Sent.TAKEN);
    }

    @Test
    void withoutTelegramThereIsNowhereToSendIt() {
        when(users.onTelegram(me)).thenReturn(new OnTelegram(null, true));

        assertThat(controller.get(principal, request).connected()).isFalse();
        assertThatThrownBy(() -> controller.test(principal, request))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        verify(telegram, never()).sendOnce(anyString(), anyString());
    }

    @Test
    void whoIsNotSignedInIsRefused() {
        when(access.currentUserId(request)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> controller.get(principal, request))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED));
    }
}
