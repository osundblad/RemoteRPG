package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.config.RrpgAuthProperties;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.SessionLogin;
import se.eris.rrpg.remoterpg.security.SignInLinking;
import se.eris.rrpg.remoterpg.security.TelegramLogin;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;
import se.eris.rrpg.remoterpg.ws.ConnectionCheck;
import se.eris.rrpg.remoterpg.ws.ParticipantSockets;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** Which ways to sign in the home page is offered. */
class AuthControllerTests {

    private static AuthController controller(boolean gate, String discordClientId, String telegramToken) {
        Users users = mock(Users.class);
        UserAccess access = new UserAccess(users, mock(ParticipantRepository.class));
        return new AuthController(new RrpgAuthProperties(gate, List.of()), access, users,
                new TelegramLogin(telegramToken), new SignInLinking(access), new SessionLogin(),
                new ParticipantSockets(mock(ConnectionCheck.class)), discordClientId);
    }

    @Test
    void offersOnlyWhatIsSetUp() {
        assertThat(controller(true, AuthController.UNSET, "").status(null).providers()).containsExactly("GOOGLE");
        assertThat(controller(true, "", "").status(null).providers()).containsExactly("GOOGLE");
        assertThat(controller(true, "abc", "42:token").status(null).providers())
                .containsExactly("GOOGLE", "DISCORD", "TELEGRAM");
        assertThat(controller(true, "abc", "42:token").status(null).telegramBotId()).isEqualTo("42");
    }

    @Test
    void offersNothingWithoutTheSignInGate() {
        assertThat(controller(false, "abc", "42:token").status(null).providers()).isEmpty();
    }
}
