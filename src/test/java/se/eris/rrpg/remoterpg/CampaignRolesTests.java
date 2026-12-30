package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.ParticipantDto;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/** The owner, the GMs and the players of a campaign (see AccessControl.md). */
@ApplicationTest
class CampaignRolesTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;

    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    AppUserRepository users;
    @Autowired
    ParticipantRepository participants;

    String tag;
    UUID ownerUser;
    UUID aliceUser;
    SessionInfo campaign;
    ParticipantPrincipal owner;
    ParticipantPrincipal alice;
    ParticipantPrincipal guest;

    @Autowired
    private Users accounts;
    @Autowired
    private DataSource dataSource;
    @Autowired
    private PlatformTransactionManager transactions;

    private UUID user(String name) {
        return users.save(new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag)).getId();
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    private ParticipantPrincipal asGm(ParticipantPrincipal p) {
        return new ParticipantPrincipal(p.participantId(), p.sessionId(), Role.GM);
    }

    private Role roleOf(ParticipantPrincipal p) {
        return participants.findById(p.participantId()).orElseThrow().getRole();
    }

    private static HttpStatus status(Throwable e) {
        return HttpStatus.valueOf(((ResponseStatusException) e).getStatusCode().value());
    }

    @BeforeEach
    void setUp() {
        tag = UUID.randomUUID().toString().substring(0, 8);
        ownerUser = user("owner");
        aliceUser = user("alice");
        campaign = sessions.create(new CreateSessionRequest("Roles", "Owner"), ownerUser);
        owner = principal(campaign);
        alice = principal(members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), aliceUser).info());
        guest = principal(members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", null), null).info());
    }

    @Test
    void theOwnerKnowsThemselvesAsOwner_andEverybodySeesWhoIs() {
        assertThat(sessions.me(owner).owner()).isTrue();
        assertThat(sessions.me(alice).owner()).isFalse();
        assertThat(board(snapshots, alice, campaign.sessionId()).participants())
                .filteredOn(ParticipantDto::owner).extracting(ParticipantDto::id)
                .containsExactly(owner.participantId());
    }

    @Test
    void everybodySeesWhoIsAnAdminOfTheServer_andWhoIsAGuest() {
        AppUser ownerAccount = users.findById(ownerUser).orElseThrow();
        ownerAccount.setStatus(UserStatus.APPROVED);
        ownerAccount.setAdmin(true);
        users.save(ownerAccount);

        var seen = board(snapshots, alice, campaign.sessionId()).participants();

        assertThat(seen).filteredOn(ParticipantDto::admin).extracting(ParticipantDto::id)
                .containsExactly(owner.participantId());
        assertThat(seen).filteredOn(p -> !p.account()).extracting(ParticipantDto::id)
                .containsExactly(guest.participantId());
    }

    @Test
    void theOwnerMakesASignedInPlayerGm_andBackAgain() {
        BoardEvent event = members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM)
                .getFirst();

        assertThat(event.type()).isEqualTo(EventType.PARTICIPANT_UPDATED);
        assertThat(event.participant().role()).isEqualTo(Role.GM);
        assertThat(roleOf(alice)).isEqualTo(Role.GM);

        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.PLAYER);
        assertThat(roleOf(alice)).isEqualTo(Role.PLAYER);
    }

    @Test
    void onlyTheOwnerChangesRoles_aGuestCannotBeGm_andTheOwnerStaysGm() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);

        assertThatThrownBy(() -> members.setRole(asGm(alice), aliceUser,
                campaign.sessionId(), guest.participantId(), Role.GM))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> members.setRole(owner, ownerUser,
                campaign.sessionId(), guest.participantId(), Role.GM))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST))
                .hasMessageContaining("Only someone signed in can be a game master");
        assertThatThrownBy(() -> members.setRole(owner, ownerUser,
                campaign.sessionId(), owner.participantId(), Role.PLAYER))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void aGmRemovesPlayers_onlyTheOwnerRemovesGms_andNobodyTheOwner() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        ParticipantPrincipal aliceGm = asGm(alice);
        UUID bobUser = user("bob");
        ParticipantPrincipal bob = principal(
                members.join(new JoinSessionRequest(campaign.joinCode(), "Bob", null), bobUser).info());
        members.setRole(owner, ownerUser, campaign.sessionId(), bob.participantId(), Role.GM);

        members.removeParticipant(aliceGm, aliceUser, campaign.sessionId(), guest.participantId());
        assertThat(participants.existsById(guest.participantId())).isFalse();
        assertThatThrownBy(() -> members.removeParticipant(aliceGm, aliceUser,
                campaign.sessionId(), bob.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> members.removeParticipant(aliceGm, aliceUser,
                campaign.sessionId(), owner.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));

        members.removeParticipant(owner, ownerUser, campaign.sessionId(), bob.participantId());
        assertThat(participants.existsById(bob.participantId())).isFalse();
    }

    /** Trying many addresses to find out who has an account here is stopped: after ten unknown ones, for an hour. */
    @Test
    void aGmCannotKeepTryingEmails() {
        UUID daveUser = user("dave");
        for (int i = 0; i < CampaignMembers.MAX_UNKNOWN_EMAILS; i++) {
            String email = "nobody" + i + "-" + tag + "@example.com";
            assertThatThrownBy(() -> members.addMember(owner, null, campaign.sessionId(), email))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        assertThatThrownBy(() -> members.addMember(owner, null, campaign.sessionId(), "dave-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThat(members.campaignsOf(daveUser)).isEmpty();
    }

    /** Another campaign gives no more tries, neither to the user signed in nor to the one whose place it is. */
    @Test
    void aUserCannotKeepTryingEmailsInAnotherCampaign() {
        user("dave");
        for (int i = 0; i < CampaignMembers.MAX_UNKNOWN_EMAILS; i++) {
            String email = "nobody" + i + "-" + tag + "@example.com";
            assertThatThrownBy(() -> members.addMember(owner, ownerUser, campaign.sessionId(), email))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }
        ParticipantPrincipal next = principal(sessions.create(new CreateSessionRequest("Next", "Owner"), ownerUser));

        String daves = "dave-" + tag + "@example.com";
        for (UUID signedIn : Arrays.asList(ownerUser, null)) {
            assertThatThrownBy(() -> members.addMember(next, signedIn, next.sessionId(), daves))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        }
        ParticipantPrincipal others = principal(sessions.create(new CreateSessionRequest("Hers", "Alice"), aliceUser));
        assertThat(members.addMember(others, aliceUser, others.sessionId(), daves).participant().account()).isTrue();
    }

    /** However many campaigns the user asks in at the same moment, no more emails are answered than an hour allows. */
    @Test
    void aUserGetsNoMoreTriesByAskingInManyCampaignsAtOnce() throws Exception {
        List<ParticipantPrincipal> campaigns = new ArrayList<>();
        for (int i = 0; i < 3 * CampaignMembers.MAX_UNKNOWN_EMAILS; i++) {
            campaigns.add(principal(sessions.create(new CreateSessionRequest("Many " + i, "Owner"), ownerUser)));
        }
        CountDownLatch together = new CountDownLatch(1);
        List<Future<HttpStatus>> answers = new ArrayList<>();
        try (ExecutorService threads = Executors.newVirtualThreadPerTaskExecutor()) {
            for (ParticipantPrincipal gm : campaigns) {
                answers.add(threads.submit(() -> {
                    together.await();
                    return status(catchThrowable(() -> members.addMember(gm, ownerUser, gm.sessionId(),
                            "nobody-" + gm.sessionId() + "@example.com")));
                }));
            }
            together.countDown();
        }

        List<HttpStatus> given = new ArrayList<>();
        for (Future<HttpStatus> answer : answers) {
            given.add(answer.get());
        }
        assertThat(given).filteredOn(HttpStatus.NOT_FOUND::equals).hasSize(CampaignMembers.MAX_UNKNOWN_EMAILS);
        assertThat(given).filteredOn(HttpStatus.TOO_MANY_REQUESTS::equals)
                .hasSize(campaigns.size() - CampaignMembers.MAX_UNKNOWN_EMAILS);
    }

    /** Emails somebody has, and those of members, use up no tries. */
    @Test
    void emailsThatAreKnownAreNotCounted() {
        user("dave");
        String daves = "dave-" + tag + "@example.com";
        members.addMember(owner, ownerUser, campaign.sessionId(), daves);
        for (int i = 0; i <= CampaignMembers.MAX_UNKNOWN_EMAILS; i++) {
            assertThatThrownBy(() -> members.addMember(owner, ownerUser, campaign.sessionId(), daves))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        }
        String nobodys = "nobody-" + tag + "@example.com";
        assertThatThrownBy(() -> members.addMember(owner, ownerUser, campaign.sessionId(), nobodys))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
    }

    /** Guests who are GMs share their tries in all campaigns of one owner, who keeps their own. */
    @Test
    void guestsHaveNoMoreTriesInAnotherCampaignOfTheOwner() {
        user("dave");
        String daves = "dave-" + tag + "@example.com";
        SessionInfo hers = sessions.create(new CreateSessionRequest("Next", "Owner"), ownerUser);
        ParticipantPrincipal next = principal(hers);
        for (int i = 0; i < CampaignMembers.MAX_UNKNOWN_EMAILS; i++) {
            String email = "nobody" + i + "-" + tag + "@example.com";
            assertThatThrownBy(() -> members.addMember(asGm(guest), null, campaign.sessionId(), email))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }
        ParticipantPrincipal another = principal(
                members.join(new JoinSessionRequest(hers.joinCode(), "Gus", null), null).info());

        assertThatThrownBy(() -> members.addMember(asGm(another), null, next.sessionId(), daves))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThat(members.addMember(next, ownerUser, next.sessionId(), daves).participant().account()).isTrue();
    }

    /** Whoever hands something to a user has the campaign's turn, which its players would wait for too. */
    @Test
    void aUserBeingChangedReceivesNothing_andNobodyWaitsLong() throws Exception {
        UUID dave = user("dave");
        try (Connection lock = dataSource.getConnection()) {
            lock.setAutoCommit(false);
            try (PreparedStatement select = lock.prepareStatement("select id from app_user where id = ? for update")) {
                select.setObject(1, dave);
                select.executeQuery().close();
            }

            assertThatThrownBy(() -> CompletableFuture.runAsync(() -> new TransactionTemplate(transactions)
                    .executeWithoutResult(_ -> accounts.requireMayReceive(dave))).get(10, TimeUnit.SECONDS))
                    .cause().satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
            lock.rollback();
        }
        new TransactionTemplate(transactions).executeWithoutResult(_ -> accounts.requireMayReceive(dave));
    }

    /**
     * Of two GMs of a campaign nobody owns who make each other players, or remove each other, at the same moment, the
     * second is refused: the first has changed what they are while they waited.
     */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void ofTwoGmsWhoEndEachOthersRoleOneStays(boolean removed) {
        SessionInfo made = sessions.create(new CreateSessionRequest("Nobody's", "First"), null);
        ParticipantPrincipal first = principal(made);
        ParticipantPrincipal second = principal(
                members.join(new JoinSessionRequest(made.joinCode(), "Second", null), null).info());
        members.setRole(first, null, first.sessionId(), second.participantId(), Role.GM);
        ParticipantPrincipal secondGm = asGm(second);
        UUID player = members.join(new JoinSessionRequest(made.joinCode(), "Pat", null), null).info().participantId();
        assertThat(sessions.ownsOrRuns(secondGm, first.sessionId())).isTrue();

        if (removed) {
            members.removeParticipant(first, null, first.sessionId(), second.participantId());
        } else {
            members.setRole(first, null, first.sessionId(), second.participantId(), Role.PLAYER);
        }

        assertThatThrownBy(() -> members.setRole(secondGm, null, first.sessionId(), first.participantId(), Role.PLAYER))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> members.removeParticipant(secondGm, null, first.sessionId(), first.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> members.removeParticipant(secondGm, null, first.sessionId(), player))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> members.rejoinKeyOf(secondGm, null, first.sessionId(), player))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(sessions.ownsOrRuns(secondGm, first.sessionId())).as("may delete the campaign").isFalse();
        assertThat(sessions.ownsOrRuns(first, first.sessionId())).isTrue();
        assertThat(members.rejoinKeyOf(first, null, first.sessionId(), player).rejoinKey()).isNotBlank();
        assertThat(participants.findById(first.participantId()).orElseThrow().getRole()).isEqualTo(Role.GM);
    }

    /** Neither somebody else signed in on a GM's browser nor a superadmin on a visit uses up that GM's own tries. */
    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void whoTriesEmailsInAnothersPlaceLeavesThemTheirTries(boolean visiting) {
        user("dave");
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        ParticipantPrincipal hers = new ParticipantPrincipal(alice.participantId(), campaign.sessionId(), Role.GM,
                false, visiting);
        UUID other = user("other");
        for (int i = 0; i < CampaignMembers.MAX_UNKNOWN_EMAILS; i++) {
            String email = "nobody" + i + "-" + tag + "@example.com";
            assertThatThrownBy(() -> members.addMember(hers, other, campaign.sessionId(), email))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        String daves = "dave-" + tag + "@example.com";
        ParticipantPrincipal next = principal(sessions.create(new CreateSessionRequest("Hers", "Alice"), aliceUser));
        assertThat(members.addMember(next, aliceUser, next.sessionId(), daves).participant().account()).isTrue();
        ParticipantPrincipal others = principal(sessions.create(new CreateSessionRequest("Next", "Other"), other));
        assertThatThrownBy(() -> members.addMember(others, other, others.sessionId(), daves))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
    }

    @Test
    void aGmAddsASignedInUserByEmail() {
        UUID carolUser = user("carol");

        BoardEvent added = members.addMember(owner, null, campaign.sessionId(), " Carol-" + tag + "@EXAMPLE.com ");

        assertThat(added.participant().displayName()).isEqualTo("carol " + tag); // their display name
        assertThat(added.participant().account()).isTrue();
        assertThat(members.campaignsOf(carolUser)).extracting(SessionInfo::sessionId)
                .containsExactly(campaign.sessionId());
        assertThatThrownBy(() -> members.addMember(owner, null, campaign.sessionId(), "carol-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThatThrownBy(() -> members.addMember(owner, null, campaign.sessionId(), "nobody-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> members.addMember(alice, null, campaign.sessionId(), "owner-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void aBlockedUserCannotBeAdded() {
        AppUser dave = users.findById(user("dave")).orElseThrow();
        dave.setStatus(UserStatus.BLOCKED);
        users.save(dave);

        assertThatThrownBy(() -> members.addMember(owner, null, campaign.sessionId(), dave.getEmail()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
    }

    /** Adding a member again gets the same answer when they are blocked: a GM does not learn it that way. */
    @Test
    void addingABlockedMemberAgainSaysOnlyThatTheyAreInTheCampaign() {
        AppUser carol = users.findById(user("carol")).orElseThrow();
        members.addMember(owner, null, campaign.sessionId(), carol.getEmail());
        carol.setStatus(UserStatus.BLOCKED);
        users.save(carol);

        assertThatThrownBy(() -> members.addMember(owner, null, campaign.sessionId(), carol.getEmail()))
                .hasMessageContaining("is in the campaign already")
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void aNewJoinCodeStopsTheOldOne() {
        String code = sessions.newJoinCode(owner, null, campaign.sessionId());

        assertThat(code).isNotEqualTo(campaign.joinCode());
        assertThatThrownBy(() -> members.join(new JoinSessionRequest(campaign.joinCode(), "Late", null), null))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThat(members.join(new JoinSessionRequest(code, "Late", null), null).info().sessionId())
                .isEqualTo(campaign.sessionId());
        assertThatThrownBy(() -> sessions.newJoinCode(alice, null, campaign.sessionId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    /**
     * The owner's campaign login alone does not hand the campaign over: on a browser that still holds it, somebody
     * else signed in there (or nobody) neither makes GMs, removes them, hands the campaign over nor gets a guest's key.
     */
    @Test
    void theOwnersLoginWithSomebodyElseSignedInDoesNothingThatIsTheOwners() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        for (UUID signedIn : Arrays.asList(aliceUser, null)) {
            for (Runnable ownersOnly : List.<Runnable>of(
                    () -> members.setRole(owner, signedIn, campaign.sessionId(), alice.participantId(), Role.PLAYER),
                    () -> members.removeParticipant(owner, signedIn, campaign.sessionId(), alice.participantId()),
                    () -> members.offerOwnership(owner, signedIn, campaign.sessionId(), alice.participantId()),
                    () -> members.rejoinKeyOf(owner, signedIn, campaign.sessionId(), guest.participantId()))) {
                assertThatThrownBy(ownersOnly::run)
                        .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
            }
        }
        assertThat(roleOf(alice)).isEqualTo(Role.GM);
        assertThat(sessions.me(owner).owner()).isTrue();
    }

    /**
     * A superadmin's switch to a guest's place runs the campaign as them, but does not get their rejoin key, which
     * would end the link they come back with.
     */
    @Test
    void aSwitchToAGuestsPlaceDoesNotGetTheirKey() {
        ParticipantPrincipal visit = new ParticipantPrincipal(guest.participantId(), campaign.sessionId(),
                Role.PLAYER, false, true);

        assertThatThrownBy(() -> members.rejoinKeyOf(visit, UUID.randomUUID(), campaign.sessionId(),
                guest.participantId())).satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(members.rejoinKeyOf(guest, null, campaign.sessionId(), guest.participantId()).rejoinKey())
                .isNotBlank();
    }

    @Test
    void aGmWhoEntersAsAPlayerIsOne() {
        SessionInfo asPlayer = sessions.me(new ParticipantPrincipal(owner.participantId(), owner.sessionId(),
                Role.PLAYER, true));

        assertThat(asPlayer.role()).isEqualTo(Role.PLAYER);
        assertThat(asPlayer.asPlayer()).isTrue();
        assertThat(asPlayer.joinCode()).isNull();
    }

    @Test
    void inACampaignNobodyOwns_everyGmDoesWhatAnOwnerDoes() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Nobody's", "GM"), null);
        ParticipantPrincipal gm = principal(open);
        ParticipantPrincipal player = principal(members.join(new JoinSessionRequest(open.joinCode(), "P", null), null).info());

        members.setRole(gm, null, open.sessionId(), player.participantId(), Role.GM);

        assertThat(roleOf(player)).isEqualTo(Role.GM);
        assertThat(sessions.ownsOrRuns(gm, open.sessionId())).isTrue();
    }

    @Test
    void aCoGmCannotGetTheOwnersKey_andCannotComeBackAsTheOwnerWithIt() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        ParticipantPrincipal coGm = asGm(alice);

        assertThatThrownBy(() -> members.rejoinKeyOf(coGm, aliceUser, campaign.sessionId(), owner.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        // Had they the key anyway, neither as a guest (in a private window) nor signed in as themselves does it work.
        String ownersKey = campaign.rejoinKey();
        JoinSessionRequest asOwner = new JoinSessionRequest(campaign.joinCode(), "Mallory", ownersKey);
        assertThatThrownBy(() -> members.join(asOwner, null))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        // Signed in, they get their own place back, whatever key they bring.
        assertThat(members.join(asOwner, aliceUser).info().participantId()).isEqualTo(alice.participantId());
        // Someone with an account who is not in the campaign yet is refused the owner's place too.
        assertThatThrownBy(() -> members.join(asOwner, user("mallory")))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(sessions.me(owner).displayName()).isNotEqualTo("Mallory");
    }

    @Test
    void theGmGetsAGuestsKey_butNotThatOfSomeoneWithAnAccount() {
        assertThat(members.rejoinKeyOf(owner, ownerUser, campaign.sessionId(), guest.participantId())
                .rejoinKey()).isNotBlank();
        assertThatThrownBy(() -> members.rejoinKeyOf(owner, ownerUser, campaign.sessionId(), alice.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        // Everyone still gets their own.
        assertThat(members.rejoinKeyOf(alice, aliceUser, campaign.sessionId(), alice.participantId())
                .rejoinKey()).isNotBlank();
    }

    @Test
    void aCoGmDoesNotGetAGuestsKey_onlyTheOwnerDoes() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        ParticipantPrincipal coGm = asGm(alice);

        assertThatThrownBy(() -> members.rejoinKeyOf(coGm, aliceUser, campaign.sessionId(), guest.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(members.rejoinKeyOf(owner, ownerUser, campaign.sessionId(), guest.participantId())
                .rejoinKey()).isNotBlank();
        assertThat(members.rejoinKeyOf(coGm, aliceUser, campaign.sessionId(), alice.participantId())
                .rejoinKey()).isNotBlank();
    }

    @Test
    void inACampaignNobodyOwns_everyGmGetsAGuestsKey() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Nobody's", "GM"), null);
        ParticipantPrincipal gm = principal(open);
        ParticipantPrincipal other = principal(members.join(new JoinSessionRequest(open.joinCode(), "O", null), null).info());
        ParticipantPrincipal player = principal(members.join(new JoinSessionRequest(open.joinCode(), "P", null), null).info());
        members.setRole(gm, null, open.sessionId(), other.participantId(), Role.GM);
        ParticipantPrincipal coGm = asGm(other);

        assertThat(members.rejoinKeyOf(coGm, null, open.sessionId(), player.participantId()).rejoinKey()).isNotBlank();
    }

    @Test
    void theOwnerComesBackWithTheirOwnKey_andAGuestWithTheirs() {
        SessionInfo back = members.join(new JoinSessionRequest(campaign.joinCode(), "Owner", campaign.rejoinKey()),
                ownerUser).info();
        assertThat(back.participantId()).isEqualTo(owner.participantId());

        String guestKey = members.rejoinKeyOf(guest, null, campaign.sessionId(), guest.participantId()).rejoinKey();
        SessionInfo guestBack = members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", guestKey), null).info();
        assertThat(guestBack.participantId()).isEqualTo(guest.participantId());
    }
}
