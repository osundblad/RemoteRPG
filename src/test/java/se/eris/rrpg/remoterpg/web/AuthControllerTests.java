package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.dto.AuthStatus;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.SignIns;
import se.eris.rrpg.remoterpg.security.TelegramLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ConnectionCheck;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;
import se.eris.rrpg.remoterpg.ws.WaitingFrames;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** Which ways to sign in the home page is offered. */
class AuthControllerTests {

    private static AuthController controller(boolean gate, String discordClientId, String telegramToken) {
        Users users = mock(Users.class);
        UserAccess access = new UserAccess(users, mock(ParticipantRepository.class));
        SignInLinking linking = new SignInLinking(access);
        return new AuthController(new RrpgAuthProperties(gate, List.of()), access, new SignIns(users, linking),
                new TelegramLogin(telegramToken), linking, new SessionLogin(),
                new ParticipantSockets(mock(ConnectionCheck.class), new WaitingFrames()), discordClientId);
    }

    /** The status for a browser nobody is signed in on. */
    private static AuthStatus status(AuthController controller) {
        return controller.status(new MockHttpServletRequest());
    }

    @Test
    void offersOnlyWhatIsSetUp() {
        assertThat(status(controller(true, AuthController.UNSET, "")).providers()).containsExactly("GOOGLE");
        assertThat(status(controller(true, "", "")).providers()).containsExactly("GOOGLE");
        assertThat(status(controller(true, "abc", "42:token")).providers())
                .containsExactly("GOOGLE", "DISCORD", "TELEGRAM");
        assertThat(status(controller(true, "abc", "42:token")).telegramBotId()).isEqualTo("42");
    }

    @Test
    void offersNothingWithoutTheSignInGate() {
        assertThat(status(controller(false, "abc", "42:token")).providers()).isEmpty();
    }
}
