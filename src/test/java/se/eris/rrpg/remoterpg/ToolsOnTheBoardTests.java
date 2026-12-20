package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.BoardTool;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.SignInProvider;
import se.eris.rrpg.remoterpg.domain.UserIdentity;
import se.eris.rrpg.remoterpg.domain.UserSettings;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.Dtos;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SettingsChange;
import se.eris.rrpg.remoterpg.dto.UserSettingsChange;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.UserIdentityRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSettings;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.DrawingCommands;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.web.UserSettingsController;

import java.util.Arrays;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * "Tools on the board": the sections a campaign may go without. Each campaign has its own set, which its GMs change; a
 * new one starts with its creator's defaults, kept with a signed-in user's account and sent by a guest's browser.
 */
@SignInRequiredTest
class ToolsOnTheBoardTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSettings boardSettings;
    @Autowired
    UserSettingsController settingsController;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserIdentityRepository identities;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    DrawingCommands drawingCommands;

    private AppUser approvedUser(String name) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(UserStatus.APPROVED);
        users.save(user);
        // Signs in with Google; its id there is the user's id, which browserOf uses.
        identities.save(new UserIdentity(user.getId(), SignInProvider.GOOGLE, user.getId().toString()));
        return user;
    }

    /** A request from a browser signed in with Google as the user. */
    private static MockHttpServletRequest browserOf(AppUser user) {
        DefaultOAuth2User google = new DefaultOAuth2User(List.of(),
                Map.of("sub", user.getId().toString(), "email", user.getEmail(), "email_verified", true), "sub");
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY,
                new SecurityContextImpl(new OAuth2AuthenticationToken(google, List.of(), "google")));
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        return request;
    }

    private Set<BoardTool> toolsOf(UUID sessionId) {
        return campaigns.findById(sessionId).orElseThrow().getRules().tools();
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    private static List<String> names(BoardTool... tools) {
        return Arrays.stream(tools).map(Enum::name).toList();
    }

    @Nested
    class ANewCampaign {

        @Test
        void ofAUserWhoChoseNothingStartsWithTheFirstDefaults() {
            AppUser gm = approvedUser("first");

            SessionInfo campaign = sessions.create(new CreateSessionRequest("First", null), gm.getId());

            assertThat(toolsOf(campaign.sessionId())).containsExactly(BoardTool.DRAW);
        }

        /** A signed-in creator's defaults come from their account, whatever their browser sends. */
        @Test
        void ofASignedInUserStartsWithTheirAccountsDefaults() {
            AppUser gm = approvedUser("learned");
            settingsController.save(new UserSettingsChange(names(BoardTool.SHEET, BoardTool.WALLS)), browserOf(gm));

            SessionInfo campaign = sessions.create(
                    new CreateSessionRequest("Second", null, names(BoardTool.CLOCKS)), gm.getId());

            assertThat(toolsOf(campaign.sessionId())).containsExactly(BoardTool.WALLS, BoardTool.SHEET);
        }

        @Test
        void ofAGuestStartsWithTheToolsTheirBrowserSends() {
            SessionInfo campaign = sessions.create(
                    new CreateSessionRequest("Guest's", "Guest", List.of("NOTES", "OBJECTS", "TELEPORTER")), null);

            assertThat(toolsOf(campaign.sessionId())).containsExactly(BoardTool.NOTES, BoardTool.OBJECTS);
        }

        @ParameterizedTest
        @NullSource
        void ofAGuestWhoseBrowserSendsNoneStartsWithTheFirstDefaults(List<String> tools) {
            SessionInfo campaign = sessions.create(new CreateSessionRequest("Guest's", "Guest", tools), null);

            assertThat(toolsOf(campaign.sessionId())).isEqualTo(BoardTool.FIRST_DEFAULTS);
        }

        @Test
        void ofAGuestMayStartWithNoToolAtAll() {
            SessionInfo campaign = sessions.create(new CreateSessionRequest("Bare", "Guest", List.of()), null);

            assertThat(toolsOf(campaign.sessionId())).isEmpty();
        }
    }

    @Nested
    class TheAccountsDefaults {

        @Test
        void areNoneUntilChosen() {
            AppUser user = approvedUser("fresh");

            assertThat(settingsController.get(browserOf(user))).isEqualTo(UserSettings.NONE);
            assertThat(UserSettings.NONE.toolsForNewCampaigns()).isEqualTo(BoardTool.FIRST_DEFAULTS);
        }

        @Test
        void areSavedWithoutTheNamesOfNoToolAndReadBack() {
            AppUser user = approvedUser("saver");

            UserSettings saved = settingsController.save(
                    new UserSettingsChange(List.of("HANDOUTS", "DRAW", "nonsense", "DRAW")), browserOf(user));

            assertThat(saved.newCampaignTools()).containsExactly(BoardTool.DRAW, BoardTool.HANDOUTS);
            assertThat(settingsController.get(browserOf(user))).isEqualTo(saved);
            assertThat(users.findById(user.getId()).orElseThrow().getSettings()).isEqualTo(saved);
        }

        /** Saving none goes back to the first defaults, as chosen by nobody. */
        @Test
        void goBackToNoneWhenSavedAsNone() {
            AppUser user = approvedUser("undo");
            settingsController.save(new UserSettingsChange(names(BoardTool.SHEET)), browserOf(user));

            UserSettings saved = settingsController.save(new UserSettingsChange(null), browserOf(user));

            assertThat(saved).isEqualTo(UserSettings.NONE);
            assertThat(settingsController.get(browserOf(user))).isEqualTo(UserSettings.NONE);
        }

        @Test
        void mayBeAnEmptyChoice() {
            AppUser user = approvedUser("minimal");

            UserSettings saved = settingsController.save(new UserSettingsChange(List.of()), browserOf(user));

            assertThat(saved.newCampaignTools()).isEmpty();
            assertThat(saved.toolsForNewCampaigns()).isEmpty();
        }

        @Test
        void areOnlyForSomeoneSignedIn() {
            MockHttpServletRequest nobody = new MockHttpServletRequest();

            assertThatThrownBy(() -> settingsController.get(nobody))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.UNAUTHORIZED));
            assertThatThrownBy(() -> settingsController.save(new UserSettingsChange(List.of()), nobody))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.UNAUTHORIZED));
        }
    }

    @Nested
    class ACampaignsOwnTools {

        /** The GM's personal defaults only start a campaign: changing them later changes no campaign. */
        @Test
        void stayWhenTheCreatorsDefaultsChange() {
            AppUser gm = approvedUser("steady");
            SessionInfo campaign = sessions.create(new CreateSessionRequest("Steady", null), gm.getId());

            settingsController.save(new UserSettingsChange(names(BoardTool.values())), browserOf(gm));

            assertThat(toolsOf(campaign.sessionId())).containsExactly(BoardTool.DRAW);
        }

        @Test
        void areTurnedOnAndOffByTheGmOneByOneKeepingTheRest() {
            SessionInfo campaign = sessions.create(new CreateSessionRequest("Changing", "GM", List.of("DRAW")), null);
            ParticipantPrincipal gm = principal(campaign);

            Map<BoardTool, Boolean> change = new EnumMap<>(BoardTool.class);
            change.put(BoardTool.WALLS, true);
            change.put(BoardTool.SHEET, true);
            change.put(BoardTool.DRAW, false);
            BoardEvent changed = boardSettings.updateSettings(gm, campaign.sessionId(), SettingsChange.ofTools(change));
            BoardEvent again = boardSettings.updateSettings(gm, campaign.sessionId(),
                    SettingsChange.ofTools(Map.of(BoardTool.NOTES, true)));

            assertThat(changed.settings().tools()).containsExactly(BoardTool.WALLS, BoardTool.SHEET);
            assertThat(again.settings().tools()).containsExactly(BoardTool.WALLS, BoardTool.NOTES, BoardTool.SHEET);
            assertThat(toolsOf(campaign.sessionId())).isEqualTo(again.settings().tools());
        }

        @Test
        void stayAsTheyAreWhenAChangeNamesNone() {
            SessionInfo campaign = sessions.create(new CreateSessionRequest("Same", "GM", List.of("CLOCKS")), null);

            BoardEvent changed = boardSettings.updateSettings(principal(campaign), campaign.sessionId(),
                    new SettingsChange(null, null, false, null));

            assertThat(changed.settings().tools()).containsExactly(BoardTool.CLOCKS);
            assertThat(changed.settings().playersDraw()).isFalse();
        }

        @Test
        void areChangedByTheGmOnly() {
            SessionInfo campaign = sessions.create(new CreateSessionRequest("Guarded", "GM", List.of()), null);
            SessionInfo player = members.join(new JoinSessionRequest(
                    campaigns.findById(campaign.sessionId()).orElseThrow().getJoinCode(), "Pip", null), null).info();
            assertThat(player.role()).isEqualTo(Role.PLAYER);

            assertThatThrownBy(() -> boardSettings.updateSettings(principal(player), campaign.sessionId(),
                    SettingsChange.ofTools(Map.of(BoardTool.SHEET, true))))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            assertThat(toolsOf(campaign.sessionId())).isEmpty();
        }

        @Test
        void reachEverybodyWithTheSettings() {
            SessionInfo campaign = sessions.create(new CreateSessionRequest("Told", "GM", List.of("HANDOUTS")), null);

            BoardEvent changed = boardSettings.updateSettings(principal(campaign), campaign.sessionId(),
                    SettingsChange.ofTools(Map.of(BoardTool.OBJECTS, true)));

            assertThat(changed.settings().forPlayers().tools()).containsExactly(BoardTool.HANDOUTS, BoardTool.OBJECTS);
        }
    }

    @Test
    void playersDrawOnlyWhileTheCampaignHasDraw_whateverTheHiddenRuleSays() {
        TestCampaign made = TestCampaign.create(sessions, members, snapshots, "Draw off", "Pip");
        ParticipantPrincipal player = made.player();
        Runnable draw = () -> drawingCommands.addStroke(player, made.sessionId(), made.mapId(),
                Dtos.addStroke("#ff0000", 3, List.of(0.0, 0.0, 40.0, 40.0)));
        boardSettings.updateSettings(made.gm(), made.sessionId(), SettingsChange.ofTools(Map.of(BoardTool.DRAW, true)));
        draw.run(); // players may draw (the rule's default) and the campaign has Draw

        boardSettings.updateSettings(made.gm(), made.sessionId(), SettingsChange.ofTools(Map.of(BoardTool.DRAW, false)));
        assertThat(campaigns.findById(made.sessionId()).orElseThrow().getRules().playersDraw())
                .as("the rule itself is left as it was").isTrue();
        assertThatThrownBy(draw::run).satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        drawingCommands.addStroke(made.gm(), made.sessionId(), made.mapId(),
                Dtos.addStroke("#000000", 3, List.of(0.0, 0.0, 10.0, 10.0))); // the GM is not held back

        boardSettings.updateSettings(made.gm(), made.sessionId(), SettingsChange.ofTools(Map.of(BoardTool.DRAW, true)));
        draw.run();
    }

    @ParameterizedTest
    @ValueSource(strings = {"WALLS", "SHEET", "OBJECTS"})
    void aCampaignTurnedOnForWhatItWasMadeWithKeepsWhatItHad(String name) {
        BoardTool tool = BoardTool.valueOf(name);
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Made", "GM", List.of("DRAW")), null);

        boardSettings.turnOnForNewCampaign(campaign.sessionId(), Set.of(tool));

        assertThat(toolsOf(campaign.sessionId())).containsExactlyInAnyOrder(BoardTool.DRAW, tool);
    }
}
