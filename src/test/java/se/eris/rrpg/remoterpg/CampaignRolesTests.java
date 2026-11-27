package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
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
import se.eris.rrpg.remoterpg.service.SessionService;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The owner, the GMs and the players of a campaign (see AccessControl.md). */
@Import(TestcontainersConfiguration.class)
@SpringBootTest
class CampaignRolesTests {

    @Autowired
    SessionService sessions;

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
        alice = principal(sessions.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), aliceUser).info());
        guest = principal(sessions.join(new JoinSessionRequest(campaign.joinCode(), "Gus", null)).info());
    }

    @Test
    void theOwnerKnowsThemselvesAsOwner_andEverybodySeesWhoIs() {
        assertThat(sessions.me(owner).owner()).isTrue();
        assertThat(sessions.me(alice).owner()).isFalse();
        assertThat(snapshots.snapshot(alice, campaign.sessionId()).participants())
                .filteredOn(ParticipantDto::owner).extracting(ParticipantDto::id)
                .containsExactly(owner.participantId());
    }

    @Test
    void everybodySeesWhoIsAnAdminOfTheServer_andWhoIsAGuest() {
        AppUser ownerAccount = users.findById(ownerUser).orElseThrow();
        ownerAccount.setStatus(UserStatus.APPROVED);
        ownerAccount.setAdmin(true);
        users.save(ownerAccount);

        var seen = snapshots.snapshot(alice, campaign.sessionId()).participants();

        assertThat(seen).filteredOn(ParticipantDto::admin).extracting(ParticipantDto::id)
                .containsExactly(owner.participantId());
        assertThat(seen).filteredOn(p -> !p.account()).extracting(ParticipantDto::id)
                .containsExactly(guest.participantId());
    }

    @Test
    void theOwnerMakesASignedInPlayerGm_andBackAgain() {
        BoardEvent event = sessions.setRole(owner, campaign.sessionId(), alice.participantId(), Role.GM);

        assertThat(event.type()).isEqualTo(EventType.PARTICIPANT_UPDATED);
        assertThat(event.participant().role()).isEqualTo(Role.GM);
        assertThat(roleOf(alice)).isEqualTo(Role.GM);

        sessions.setRole(owner, campaign.sessionId(), alice.participantId(), Role.PLAYER);
        assertThat(roleOf(alice)).isEqualTo(Role.PLAYER);
    }

    @Test
    void onlyTheOwnerChangesRoles_aGuestCannotBeGm_andTheOwnerStaysGm() {
        sessions.setRole(owner, campaign.sessionId(), alice.participantId(), Role.GM);

        assertThatThrownBy(() -> sessions.setRole(asGm(alice), campaign.sessionId(), guest.participantId(), Role.GM))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> sessions.setRole(owner, campaign.sessionId(), guest.participantId(), Role.GM))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThatThrownBy(() -> sessions.setRole(owner, campaign.sessionId(), owner.participantId(), Role.PLAYER))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void aGmRemovesPlayers_onlyTheOwnerRemovesGms_andNobodyTheOwner() {
        sessions.setRole(owner, campaign.sessionId(), alice.participantId(), Role.GM);
        ParticipantPrincipal aliceGm = asGm(alice);
        UUID bobUser = user("bob");
        ParticipantPrincipal bob = principal(
                sessions.join(new JoinSessionRequest(campaign.joinCode(), "Bob", null), bobUser).info());
        sessions.setRole(owner, campaign.sessionId(), bob.participantId(), Role.GM);

        sessions.removeParticipant(aliceGm, campaign.sessionId(), guest.participantId());
        assertThat(participants.existsById(guest.participantId())).isFalse();
        assertThatThrownBy(() -> sessions.removeParticipant(aliceGm, campaign.sessionId(), bob.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> sessions.removeParticipant(aliceGm, campaign.sessionId(), owner.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));

        sessions.removeParticipant(owner, campaign.sessionId(), bob.participantId());
        assertThat(participants.existsById(bob.participantId())).isFalse();
    }

    @Test
    void theOwnerHandsTheCampaignToAnotherSignedInGm() {
        assertThatThrownBy(() -> sessions.transferOwnership(owner, campaign.sessionId(), alice.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        sessions.setRole(owner, campaign.sessionId(), alice.participantId(), Role.GM);

        assertThat(sessions.transferOwnership(owner, campaign.sessionId(), alice.participantId()))
                .extracting(e -> e.participant().owner()).containsExactly(false, true);

        assertThat(sessions.me(asGm(alice)).owner()).isTrue();
        assertThat(sessions.me(owner).owner()).isFalse();
        assertThat(sessions.ownsOrRuns(owner, campaign.sessionId())).isFalse();
        assertThat(sessions.ownsOrRuns(asGm(alice), campaign.sessionId())).isTrue();
    }

    /** Trying many addresses to find out who has an account here is stopped: after ten unknown ones, for an hour. */
    @Test
    void aGmCannotKeepTryingEmails() {
        UUID daveUser = user("dave");
        for (int i = 0; i < SessionService.MAX_UNKNOWN_EMAILS; i++) {
            String email = "nobody" + i + "-" + tag + "@example.com";
            assertThatThrownBy(() -> sessions.addMember(owner, campaign.sessionId(), email))
                    .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        }

        assertThatThrownBy(() -> sessions.addMember(owner, campaign.sessionId(), "dave-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThat(sessions.campaignsOf(daveUser)).isEmpty();
    }

    @Test
    void aGmAddsASignedInUserByEmail() {
        UUID carolUser = user("carol");

        BoardEvent added = sessions.addMember(owner, campaign.sessionId(), " Carol-" + tag + "@EXAMPLE.com ");

        assertThat(added.participant().displayName()).isEqualTo("carol " + tag); // their display name
        assertThat(added.participant().account()).isTrue();
        assertThat(sessions.campaignsOf(carolUser)).extracting(SessionInfo::sessionId)
                .containsExactly(campaign.sessionId());
        assertThatThrownBy(() -> sessions.addMember(owner, campaign.sessionId(), "carol-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.BAD_REQUEST));
        assertThatThrownBy(() -> sessions.addMember(owner, campaign.sessionId(), "nobody-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> sessions.addMember(alice, campaign.sessionId(), "owner-" + tag + "@example.com"))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void aBlockedUserCannotBeAdded() {
        AppUser dave = users.findById(user("dave")).orElseThrow();
        dave.setStatus(UserStatus.BLOCKED);
        users.save(dave);

        assertThatThrownBy(() -> sessions.addMember(owner, campaign.sessionId(), dave.getEmail()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void aNewJoinCodeStopsTheOldOne() {
        String code = sessions.newJoinCode(owner, campaign.sessionId());

        assertThat(code).isNotEqualTo(campaign.joinCode());
        assertThatThrownBy(() -> sessions.join(new JoinSessionRequest(campaign.joinCode(), "Late", null)))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThat(sessions.join(new JoinSessionRequest(code, "Late", null)).info().sessionId())
                .isEqualTo(campaign.sessionId());
        assertThatThrownBy(() -> sessions.newJoinCode(alice, campaign.sessionId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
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
        SessionInfo open = sessions.create(new CreateSessionRequest("Nobody's", "GM"));
        ParticipantPrincipal gm = principal(open);
        ParticipantPrincipal player = principal(sessions.join(new JoinSessionRequest(open.joinCode(), "P", null)).info());

        sessions.setRole(gm, open.sessionId(), player.participantId(), Role.GM);

        assertThat(roleOf(player)).isEqualTo(Role.GM);
        assertThat(sessions.ownsOrRuns(gm, open.sessionId())).isTrue();
    }

    @Test
    void aCoGmCannotGetTheOwnersKey_andCannotComeBackAsTheOwnerWithIt() {
        sessions.setRole(owner, campaign.sessionId(), alice.participantId(), Role.GM);
        ParticipantPrincipal coGm = asGm(alice);

        assertThatThrownBy(() -> sessions.rejoinKeyOf(coGm, campaign.sessionId(), owner.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        // Had they the key anyway, neither as a guest (in a private window) nor signed in as themselves does it work.
        String ownersKey = campaign.rejoinKey();
        JoinSessionRequest asOwner = new JoinSessionRequest(campaign.joinCode(), "Mallory", ownersKey);
        assertThatThrownBy(() -> sessions.join(asOwner))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        // Signed in, they get their own place back, whatever key they bring.
        assertThat(sessions.join(asOwner, aliceUser).info().participantId()).isEqualTo(alice.participantId());
        // Someone with an account who is not in the campaign yet is refused the owner's place too.
        assertThatThrownBy(() -> sessions.join(asOwner, user("mallory")))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThat(sessions.me(owner).displayName()).isNotEqualTo("Mallory");
    }

    @Test
    void theGmGetsAGuestsKey_butNotThatOfSomeoneWithAnAccount() {
        assertThat(sessions.rejoinKeyOf(owner, campaign.sessionId(), guest.participantId()).rejoinKey()).isNotBlank();
        assertThatThrownBy(() -> sessions.rejoinKeyOf(owner, campaign.sessionId(), alice.participantId()))
                .satisfies(e -> assertThat(status(e)).isEqualTo(HttpStatus.FORBIDDEN));
        // Everyone still gets their own.
        assertThat(sessions.rejoinKeyOf(alice, campaign.sessionId(), alice.participantId()).rejoinKey()).isNotBlank();
    }

    @Test
    void theOwnerComesBackWithTheirOwnKey_andAGuestWithTheirs() {
        SessionInfo back = sessions.join(new JoinSessionRequest(campaign.joinCode(), "Owner", campaign.rejoinKey()),
                ownerUser).info();
        assertThat(back.participantId()).isEqualTo(owner.participantId());

        String guestKey = sessions.rejoinKeyOf(guest, campaign.sessionId(), guest.participantId()).rejoinKey();
        SessionInfo guestBack = sessions.join(new JoinSessionRequest(campaign.joinCode(), "Gus", guestKey)).info();
        assertThat(guestBack.participantId()).isEqualTo(guest.participantId());
    }
}
