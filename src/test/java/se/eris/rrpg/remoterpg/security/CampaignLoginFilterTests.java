package se.eris.rrpg.remoterpg.security;

import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.service.Users;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The roles a request gets from the Google sign-in are the user's roles now, not those it was signed in with. */
class CampaignLoginFilterTests {

    private final SessionLogin logins = mock(SessionLogin.class);
    private final ParticipantRepository participants = mock(ParticipantRepository.class);
    private final Users users = mock(Users.class);
    private final UserAccess access = new UserAccess(users, participants);
    private final SignedInRequests signedInRequests = new SignedInRequests();
    private final VisitsEnded visitsEnded = new VisitsEnded();
    private final CampaignLoginFilter filter = new CampaignLoginFilter(logins, access, signedInRequests,
            visitsEnded);

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    /** A login as the browser keeps it, made as a guest's place. */
    private static SessionLogin.Kept kept(ParticipantPrincipal login) {
        return new SessionLogin.Kept(login, 1, 0, null);
    }

    /** A Google sign-in as kept in the HTTP session, with the host role it was given before user accounts. */
    private static OAuth2AuthenticationToken google() {
        DefaultOAuth2User user = new DefaultOAuth2User(
                List.of(new SimpleGrantedAuthority("OIDC_USER"), new SimpleGrantedAuthority("ROLE_GM_ALLOWED")),
                Map.of("sub", "1", "email", "someone@example.com", "email_verified", true), "sub");
        return new OAuth2AuthenticationToken(user, user.getAuthorities(), "google");
    }

    /** What the request is authenticated as, after the filter, with the sign-in in the session and maybe a login. */
    private Authentication filtered(Users.ServerRole role, ParticipantPrincipal login) throws Exception {
        return filtered(role, login, login == null ? Role.PLAYER : login.role());
    }

    /** As above, with the participant's role in the campaign now ({@code dbRole}). */
    private Authentication filtered(Users.ServerRole role, ParticipantPrincipal login, Role dbRole) throws Exception {
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, role));
        when(logins.selected(any())).thenReturn(Optional.ofNullable(login).map(CampaignLoginFilterTests::kept));
        if (login != null) {
            Participant participant = new Participant(login.sessionId(), "Someone", dbRole);
            participant.setId(login.participantId());
            when(participants.findOutOfTrash(login.participantId(), login.sessionId()))
                    .thenReturn(Optional.of(participant));
        }
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        Authentication[] seen = new Authentication[1];
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/me");
        filter.doFilter(request, new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());
        return seen[0];
    }

    private static List<String> roles(Authentication authentication) {
        return authentication.getAuthorities().stream().map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith("ROLE_")).toList();
    }

    /**
     * A request let in with the browser's sign-in is under way while it is handled: the browser signed out meanwhile,
     * it no longer counts as signed in; once handled, or failed, nothing of it stays.
     */
    @Test
    void aSignedInRequestIsUnderWayWhileHandled_andASignOutMeanwhileReachesIt() throws Exception {
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.USER));
        when(logins.selected(any())).thenReturn(Optional.empty());
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/me");
        String sessionId = request.getSession(true).getId();
        boolean[] seen = new boolean[2];

        filter.doFilter(request, new MockHttpServletResponse(), (_, _) -> {
            seen[0] = signedInRequests.stillSignedIn(request);
            signedInRequests.ended(sessionId);
            seen[1] = signedInRequests.stillSignedIn(request);
        });

        assertThat(seen).containsExactly(true, false);
        assertThat(signedInRequests.sessionsUnderWay()).isZero();

        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        MockHttpServletRequest failing = new MockHttpServletRequest("GET", "/api/me");
        failing.getSession(true);
        assertThatThrownBy(() -> filter.doFilter(failing, new MockHttpServletResponse(), (_, _) -> {
            throw new IllegalStateException("The handler fails");
        })).hasMessage("The handler fails");
        assertThat(signedInRequests.sessionsUnderWay()).isZero();
    }

    /** A request that read its session just before the browser signed out, and is let in just after, counts no more. */
    @Test
    void aRequestLetInJustAfterItsBrowserSignedOutCountsNoMore() throws Exception {
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.USER));
        when(logins.selected(any())).thenReturn(Optional.empty());
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/sessions");
        signedInRequests.ended(request.getSession(true).getId());
        boolean[] stillSignedIn = new boolean[1];

        filter.doFilter(request, new MockHttpServletResponse(),
                (_, _) -> stillSignedIn[0] = signedInRequests.stillSignedIn(request));

        assertThat(stillSignedIn[0]).isFalse();
    }

    /** A guest's request, let in with a campaign login alone, is under way too: signing that browser out reaches it. */
    @Test
    void aGuestsRequestIsUnderWay_andASignOutMeanwhileReachesIt() throws Exception {
        ParticipantPrincipal login = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);
        Participant guest = new Participant(login.sessionId(), "Guest", Role.PLAYER);
        guest.setId(login.participantId());
        when(logins.selected(any())).thenReturn(Optional.of(kept(login)));
        when(participants.findOutOfTrash(login.participantId(), login.sessionId())).thenReturn(Optional.of(guest));
        SecurityContextHolder.clearContext();
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/sessions/x/notes");
        String sessionId = request.getSession(true).getId();
        boolean[] seen = new boolean[2];

        filter.doFilter(request, new MockHttpServletResponse(), (_, _) -> {
            seen[0] = signedInRequests.stillSignedIn(request);
            signedInRequests.ended(sessionId);
            seen[1] = signedInRequests.stillSignedIn(request);
        });

        assertThat(seen).containsExactly(true, false);
        assertThat(signedInRequests.sessionsUnderWay()).isZero();
    }

    /**
     * A request of a browser whose only logins are guests' of campaigns in the trash, which let it in nowhere, is under
     * way too: a restore or a deletion for good that waits for the campaign's turn notices a sign-out meanwhile.
     */
    @Test
    void aRequestWhoseOnlyLoginsAreInTheTrashIsUnderWay_andASignOutMeanwhileReachesIt() throws Exception {
        ParticipantPrincipal login = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
        when(logins.selected(any())).thenReturn(Optional.of(kept(login)));
        when(participants.findOutOfTrash(login.participantId(), login.sessionId())).thenReturn(Optional.empty());
        SecurityContextHolder.clearContext();
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/me/logins/x/campaign/restore");
        request.getSession(true).setAttribute(SessionLogin.PREFIX + login.participantId(), kept(login));
        String sessionId = request.getSession().getId();
        boolean[] seen = new boolean[2];

        filter.doFilter(request, new MockHttpServletResponse(), (_, _) -> {
            seen[0] = signedInRequests.stillSignedIn(request);
            signedInRequests.ended(sessionId);
            seen[1] = signedInRequests.stillSignedIn(request);
        });

        assertThat(seen).containsExactly(true, false);
        assertThat(signedInRequests.sessionsUnderWay()).isZero();
    }

    /** A superadmin signed in on a browser whose session holds the switch {@code visit}, kept at {@code keptAt}. */
    private MockHttpServletRequest superadminsBrowserWith(ParticipantPrincipal visit, long keptAt) {
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.SUPERADMIN));
        when(logins.selected(any())).thenReturn(Optional.of(new SessionLogin.Kept(visit, keptAt, 0, null)));
        Participant place = new Participant(visit.sessionId(), "Guest GM", Role.GM);
        place.setId(visit.participantId());
        when(participants.findOutOfTrash(visit.participantId(), visit.sessionId())).thenReturn(Optional.of(place));
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/sessions/x/notes");
        request.getSession(true);
        return request;
    }

    /**
     * A request that read the browser's session just before somebody signed in there still holds the superadmin's
     * switch: kept before the browser's switches ended, it lets nothing in; one kept since does.
     */
    @Test
    void aSwitchKeptBeforeASignInOnItsBrowserLetsNoRequestIn() throws Exception {
        ParticipantPrincipal visit = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                true);
        long keptAt = System.currentTimeMillis() - 1000;
        MockHttpServletRequest request = superadminsBrowserWith(visit, keptAt);
        visitsEnded.ended(request.getSession().getId());
        Authentication[] seen = new Authentication[1];

        filter.doFilter(request, new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());

        assertThat(seen[0].getPrincipal()).isNotEqualTo(visit);
        MockHttpServletRequest since = superadminsBrowserWith(visit, System.currentTimeMillis() + 1000);
        visitsEnded.ended(since.getSession().getId());
        filter.doFilter(since, new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());
        assertThat(seen[0].getPrincipal()).isEqualTo(visit);
    }

    /** A request of a switch under way as somebody signs in on its browser is refused once its body has arrived. */
    @Test
    void aSwitchsRequestUnderWayAsSomebodySignsInCountsNoMore() throws Exception {
        ParticipantPrincipal visit = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                true);
        MockHttpServletRequest request = superadminsBrowserWith(visit, System.currentTimeMillis() - 1000);
        LetIn letIn = new LetIn(access, signedInRequests, visitsEnded);
        boolean[] seen = new boolean[2];

        filter.doFilter(request, new MockHttpServletResponse(), (_, _) -> {
            seen[0] = letIn.stillHolds(request);
            visitsEnded.ended(request.getSession().getId());
            seen[1] = letIn.stillHolds(request);
        });

        assertThat(seen).containsExactly(true, false);
    }

    /**
     * The login's authentication keeps what its WebSocket connection is checked with from its handshake on: the HTTP
     * session and when the login was kept in it, who was signed in, and for a switch the superadmin's account.
     */
    @Test
    void aLoginsAuthenticationKeepsWhatItsConnectionIsCheckedWith() throws Exception {
        ParticipantPrincipal visit = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                true);
        MockHttpServletRequest request = superadminsBrowserWith(visit, 42);
        AppUser root = new AppUser("root@example.com", "Root", "Root");
        when(users.signInOf(any())).thenReturn(new Users.SignIn(root, Users.ServerRole.SUPERADMIN));
        Authentication[] seen = new Authentication[1];

        filter.doFilter(request, new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());

        LoginDetails details = Principals.detailsOf(seen[0]).orElseThrow();
        assertThat(details.httpSessionId()).isEqualTo(request.getSession().getId());
        assertThat(details.keptAt()).isEqualTo(42);
        assertThat(details.signedInUserId()).isEqualTo(root.getId());
        assertThat(details.visitor()).isEqualTo(UserAccess.accountOf(google()).orElseThrow());
    }

    /**
     * A request with neither a sign-in nor a campaign login is never under way, and counts as signed in as far as a
     * sign-out goes.
     */
    @Test
    void aRequestWithoutASignInIsNotUnderWay() throws Exception {
        when(logins.selected(any())).thenReturn(Optional.empty());
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/me");
        request.getSession(true);
        int[] underWay = new int[1];

        filter.doFilter(request, new MockHttpServletResponse(), (_, _) -> underWay[0] = signedInRequests.sessionsUnderWay());

        assertThat(underWay[0]).isZero();
        assertThat(signedInRequests.stillSignedIn(request)).isTrue();
    }

    @Test
    void aPendingUserLosesTheHostRoleTheSignInWasGiven() throws Exception {
        Authentication authentication = filtered(Users.ServerRole.PENDING, null);

        assertThat(authentication).isInstanceOf(OAuth2AuthenticationToken.class);
        assertThat(roles(authentication)).isEmpty();
        assertThat(authentication.getAuthorities()).extracting(GrantedAuthority::getAuthority).contains("OIDC_USER");
    }

    @Test
    void anApprovedUserMayHost() throws Exception {
        assertThat(roles(filtered(Users.ServerRole.USER, null))).containsExactly("ROLE_GM_ALLOWED");
    }

    @Test
    void aSuperadminHasEveryRole() throws Exception {
        assertThat(roles(filtered(Users.ServerRole.SUPERADMIN, null)))
                .containsExactly("ROLE_GM_ALLOWED", "ROLE_ADMIN", "ROLE_SUPERADMIN");
    }

    @Test
    void aBlockedUsersSignInIsDropped() throws Exception {
        assertThat(filtered(Users.ServerRole.BLOCKED, null)).isNull();
    }

    @Test
    void aLoginActsInTheRoleTheParticipantHasNow() throws Exception {
        UUID participantId = UUID.randomUUID();
        UUID sessionId = UUID.randomUUID();

        Authentication demoted = filtered(Users.ServerRole.USER,
                new ParticipantPrincipal(participantId, sessionId, Role.GM), Role.PLAYER);
        assertThat(((ParticipantPrincipal) demoted.getPrincipal()).role()).isEqualTo(Role.PLAYER);
        assertThat(roles(demoted)).contains("ROLE_PLAYER").doesNotContain("ROLE_GM");

        Authentication promoted = filtered(Users.ServerRole.USER,
                new ParticipantPrincipal(participantId, sessionId, Role.PLAYER), Role.GM);
        assertThat(roles(promoted)).contains("ROLE_GM");
    }

    @Test
    void aGmWhoEnteredAsAPlayerActsAsOne() throws Exception {
        Authentication authentication = filtered(Users.ServerRole.USER,
                new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, true), Role.GM);

        ParticipantPrincipal principal = (ParticipantPrincipal) authentication.getPrincipal();
        assertThat(principal.role()).isEqualTo(Role.PLAYER);
        assertThat(principal.asPlayer()).isTrue();
        assertThat(roles(authentication)).contains("ROLE_PLAYER").doesNotContain("ROLE_GM");
    }

    @Test
    void theLoginOfABlockedUsersParticipantAuthenticatesNothing() throws Exception {
        UUID userId = UUID.randomUUID();
        ParticipantPrincipal login = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);
        Participant participant = new Participant(login.sessionId(), "Blocked", Role.PLAYER);
        participant.setId(login.participantId());
        participant.setUserId(userId);
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.USER));
        when(logins.selected(any())).thenReturn(Optional.of(kept(login)));
        when(participants.findOutOfTrash(login.participantId(), login.sessionId()))
                .thenReturn(Optional.of(participant));
        when(users.loginsOf(Set.of(userId))).thenReturn(Map.of(userId,
                new Users.LoginsOf(Users.NEVER_COUNTS, Set.of())));
        SecurityContextHolder.clearContext();
        Authentication[] seen = new Authentication[1];
        filter.doFilter(new MockHttpServletRequest("GET", "/api/me"), new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());

        assertThat(seen[0]).isNull();
    }

    /**
     * A login works only while its user has not been blocked since it was made: one from before a block does not come
     * back when the user is let back in.
     */
    @ParameterizedTest(name = "kept with 1, blocked {0} times now: works {1}")
    @CsvSource({"1, true", "2, false"})
    void aLoginWorksWhileItsUserHasNotBeenBlockedSince(int timesBlockedNow, boolean works) throws Exception {
        UUID userId = UUID.randomUUID();
        ParticipantPrincipal login = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);
        Participant participant = new Participant(login.sessionId(), "Let back in", Role.PLAYER);
        participant.setId(login.participantId());
        participant.setUserId(userId);
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.USER));
        when(logins.selected(any())).thenReturn(Optional.of(new SessionLogin.Kept(login, 1, 1, userId)));
        when(participants.findOutOfTrash(login.participantId(), login.sessionId()))
                .thenReturn(Optional.of(participant));
        when(users.loginsOf(Set.of(userId))).thenReturn(Map.of(userId, new Users.LoginsOf(timesBlockedNow, Set.of())));
        SecurityContextHolder.clearContext();
        Authentication[] seen = new Authentication[1];
        filter.doFilter(new MockHttpServletRequest("GET", "/api/me"), new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());

        assertThat(seen[0] != null && login.equals(seen[0].getPrincipal())).isEqualTo(works);
        if (works) {
            // Kept with the login's authentication, which a WebSocket connection keeps from its handshake on
            assertThat(Principals.keptWithOf(seen[0])).isEqualTo(new UserAccess.KeptWith(userId, 1));
        }
    }

    /**
     * The login of a superadmin's switch to a campaign lets a request in only while a superadmin is signed in: not one
     * who is a superadmin no more, or an admin only, nor anybody after them on the same browser.
     */
    @ParameterizedTest(name = "signed in as {0}: let in {1}")
    @CsvSource({"SUPERADMIN, true", "ADMIN, false", "USER, false", "PENDING, false", "BLOCKED, false"})
    void aSwitchsLoginWorksOnlyWhileASuperadminIsSignedIn(Users.ServerRole role, boolean works) throws Exception {
        ParticipantPrincipal visit = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM, false,
                true);

        Authentication seen = filtered(role, visit);

        assertThat(seen != null && visit.equals(seen.getPrincipal())).isEqualTo(works);
        if (!works) {
            assertThat(seen == null || roles(seen).stream().noneMatch("ROLE_GM"::equals)).isTrue();
        }
    }

    /**
     * A sign-in works only while its user has not been blocked since it was made, as the browser's session keeps it;
     * one kept before that was counts as made before any block, and one of another account tells nothing.
     */
    @ParameterizedTest(name = "kept {0}, blocked {1} times now: signed in {2}")
    @CsvSource({"this, 2, 2, true", "this, 1, 2, false", "none, 0, 0, true", "none, 0, 1, false",
            "another, 2, 2, false"})
    void aSignInWorksWhileItsUserHasNotBeenBlockedSince(String keptFor, int kept, int timesBlockedNow, boolean works)
            throws Exception {
        AppUser user = new AppUser("someone@example.com", "Someone", "Someone");
        user.setStatus(UserStatus.APPROVED);
        user.setTimesBlocked(timesBlockedNow);
        when(users.signInOf(any())).thenReturn(new Users.SignIn(user, Users.ServerRole.USER));
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/me");
        Users.Account account = UserAccess.accountOf(google()).orElseThrow();
        switch (keptFor) {
            case "this" -> UserAccess.keepSignIn(request.getSession(true), account, kept);
            case "another" -> UserAccess.keepSignIn(request.getSession(true),
                    new Users.Account(account.provider(), "2", null, false, "Someone else"), kept);
            default -> request.getSession(true);
        }
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        Authentication[] seen = new Authentication[1];
        filter.doFilter(request, new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());

        assertThat(seen[0] != null).isEqualTo(works);
    }

    @Test
    void aRemovedParticipantsLoginAuthenticatesNothing() throws Exception {
        ParticipantPrincipal gone = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.PLAYER);
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.USER));
        when(logins.selected(any())).thenReturn(Optional.of(kept(gone)));
        when(participants.findOutOfTrash(gone.participantId(), gone.sessionId())).thenReturn(Optional.empty());
        SecurityContextHolder.clearContext();
        Authentication[] seen = new Authentication[1];
        filter.doFilter(new MockHttpServletRequest("GET", "/api/me"), new MockHttpServletResponse(),
                (_, _) -> seen[0] = SecurityContextHolder.getContext().getAuthentication());

        assertThat(seen[0]).isNull();
    }

    @Test
    void aCampaignLoginGetsTheUsersRolesToo() throws Exception {
        ParticipantPrincipal gm = new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);

        Authentication authentication = filtered(Users.ServerRole.ADMIN, gm);

        assertThat(authentication.getPrincipal()).isEqualTo(gm);
        assertThat(roles(authentication)).containsExactly("ROLE_GM", "ROLE_GM_ALLOWED", "ROLE_ADMIN");
    }

    /** The app's files and signing in are not authenticated as a campaign login; the API and the WebSocket are. */
    @ParameterizedTest
    @CsvSource({"/api/me, true", "/api/sessions/x/board, true", "/ws, true", "/ws/info, true",
            "/, false", "/index.html, false", "/assets/main.js, false", "/wsx, false", "/apis, false",
            "/api/auth/status, false", "/oauth2/authorization/google, false", "/login/oauth2/code/google, false"})
    void onlyTheApiAndTheWebSocketAreFiltered(String path, boolean filtered) throws Exception {
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.USER));
        when(logins.selected(any())).thenReturn(Optional.empty());
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));

        filter.doFilter(new MockHttpServletRequest("GET", path), new MockHttpServletResponse(), (_, _) -> {
        });

        verify(logins, times(filtered ? 1 : 0)).selected(any());
        verify(users, times(filtered ? 1 : 0)).signInOf(any());
    }

    /** The sign-in as the filter read it is the request's: asking for it again does not read it again. */
    @Test
    void theSignInIsReadOnceForARequest() throws Exception {
        when(users.signInOf(any())).thenReturn(new Users.SignIn(null, Users.ServerRole.USER));
        when(logins.selected(any())).thenReturn(Optional.empty());
        SecurityContextHolder.setContext(new SecurityContextImpl(google()));
        List<Optional<UserAccess.SignedIn>> seen = new ArrayList<>();

        filter.doFilter(new MockHttpServletRequest("GET", "/api/me"), new MockHttpServletResponse(),
                (request, _) -> seen.add(access.currentSignIn((HttpServletRequest) request)));

        assertThat(seen).singleElement().satisfies(signedIn ->
                assertThat(signedIn.orElseThrow().role()).isEqualTo(Users.ServerRole.USER));
        verify(users, times(1)).signInOf(any());
    }
}
