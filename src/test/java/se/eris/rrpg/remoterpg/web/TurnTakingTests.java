package se.eris.rrpg.remoterpg.web;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.mock.web.MockHttpServletRequest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Reading takes no turn of its campaign; a change takes it once its body is read, an upload once it has arrived. */
class TurnTakingTests {

    private final UserAccess users = mock(UserAccess.class);

    @ParameterizedTest
    @CsvSource({"GET, application/json, NONE", "HEAD, , NONE", "OPTIONS, , NONE",
            "GET, multipart/form-data; boundary=x, NONE",
            "PUT, application/json, ONCE_THE_BODY_IS_READ", "POST, , ONCE_THE_BODY_IS_READ",
            "DELETE, , ONCE_THE_BODY_IS_READ", "PATCH, application/x-www-form-urlencoded, ONCE_THE_BODY_IS_READ",
            "POST, multipart/form-data; boundary=x, ONCE_UPLOADED", "PUT, Multipart/Form-Data, ONCE_UPLOADED"})
    void theTurnIsTakenAsTheRequestSays(String method, String contentType, TurnTaking taking) {
        MockHttpServletRequest request = new MockHttpServletRequest(method, "/api/sessions/x/name");
        request.setContentType(contentType);

        assertThat(TurnTaking.of(request)).isEqualTo(taking);
    }

    /** The request, signed in (as it is now, see UserAccess.currentSignIn) as a user of the role. */
    private MockHttpServletRequest signedIn(UUID campaign, Users.ServerRole role) {
        MockHttpServletRequest request = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name");
        Users.Account account = Users.Account.google(UUID.randomUUID().toString(), "ann@example.com", true, "Ann");
        when(users.currentSignIn(request)).thenReturn(Optional.of(new UserAccess.SignedIn(account,
                new AppUser("ann@example.com", "Ann", "Ann"), role)));
        return request;
    }

    /**
     * A change waits for its campaign's turn only when it may change the campaign: its login is the campaign's, or the
     * browser is signed in by an approved user (an admin, or the owner, acts on campaigns they are not logged in to).
     */
    @Test
    void onlyARequestThatMayChangeTheCampaignTakesItsTurn() {
        UUID campaign = UUID.randomUUID();
        MockHttpServletRequest own = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name");
        own.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), campaign, Role.PLAYER));
        MockHttpServletRequest others = new MockHttpServletRequest("PUT", "/api/sessions/" + campaign + "/name");
        others.setUserPrincipal(new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM));

        assertThat(TurnTaking.mayChange(own, campaign, users)).isTrue();
        assertThat(TurnTaking.mayChange(others, campaign, users)).isFalse();
        assertThat(TurnTaking.mayChange(new MockHttpServletRequest("PUT", "/"), campaign, users)).isFalse();
        assertThat(TurnTaking.mayChange(signedIn(campaign, Users.ServerRole.USER), campaign, users)).isTrue();
        assertThat(TurnTaking.mayChange(signedIn(campaign, Users.ServerRole.ADMIN), campaign, users)).isTrue();
    }

    /**
     * A sign-in that anybody can have, waiting for approval (or blocked, which UserAccess does not even give), does
     * not hold up a campaign the browser has no login of.
     */
    @ParameterizedTest
    @EnumSource(value = Users.ServerRole.class, names = {"PENDING", "BLOCKED"})
    void aSignInNotApprovedTakesNoTurn(Users.ServerRole role) {
        UUID campaign = UUID.randomUUID();

        assertThat(TurnTaking.mayChange(signedIn(campaign, role), campaign, users)).isFalse();
    }

    /** They change nothing and may take seconds, for which the campaign's players would wait. */
    @ParameterizedTest
    @CsvSource({"creatures/roll, NONE", "tables/7/forms/orc.yaml/roll, NONE", "maps/7/journeys/encounters, NONE",
            "creatures, ONCE_THE_BODY_IS_READ", "maps/7/journeys, ONCE_THE_BODY_IS_READ",
            "maps/7/journeys/8/on, ONCE_THE_BODY_IS_READ", "tokens/7/roll, ONCE_THE_BODY_IS_READ", "creatures/roll/more, ONCE_THE_BODY_IS_READ"})
    void theRollsThatChangeNothingTakeNoTurn(String path, TurnTaking taking) {
        assertThat(TurnTaking.of(new MockHttpServletRequest("POST", "/api/sessions/x/" + path))).isEqualTo(taking);
    }
}
