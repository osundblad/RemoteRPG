package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.NullSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.GameSession;
import se.eris.rrpg.remoterpg.domain.Participant;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.dto.AdminSessionDto;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.NewOwnerChoices;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.SharedCampaigns;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.AccountDeletion;
import se.eris.rrpg.remoterpg.service.CampaignDeletion;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.CampaignMembers.CampaignEvent;
import se.eris.rrpg.remoterpg.service.CampaignsLeft;
import se.eris.rrpg.remoterpg.service.Memberships;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.Users;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * Where people sign in: whoever deletes an account chooses what becomes of the campaigns others are in, and one left to
 * them has no owner until an admin gives it to somebody (see AccessControl.md).
 */
@SignInRequiredTest
@RecordApplicationEvents
class OwnerlessCampaignTests {

    @Autowired
    AccountDeletion accounts;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    Memberships memberships;
    @Autowired
    CampaignDeletion deletion;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    PlannedSessionRepository planned;
    @Autowired
    AppUserRepository users;
    @Autowired
    Users service;

    private final List<CampaignEvent> published = new ArrayList<>();
    private final List<UUID> cutOff = new ArrayList<>();
    private UUID olle;
    private UUID anna;
    private SessionInfo river;
    private ParticipantPrincipal owner;

    @BeforeEach
    void setUp() {
        olle = user("Olle");
        anna = user("Anna");
        river = sessions.create(new CreateSessionRequest("The River", null), olle);
        owner = principal(river);
    }

    private UUID user(String name) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(UserStatus.APPROVED);
        return users.save(user).getId();
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    private ParticipantPrincipal join(UUID userId) {
        return principal(members.join(new JoinSessionRequest(river.joinCode(), "Guest", null), userId).info());
    }

    private ParticipantPrincipal joinAsGm(UUID userId) {
        ParticipantPrincipal joined = join(userId);
        members.setRole(owner, olle, river.sessionId(), joined.participantId(), Role.GM);
        return new ParticipantPrincipal(joined.participantId(), joined.sessionId(), Role.GM);
    }

    private void delete(UUID user, SharedCampaigns shared) {
        accounts.delete(new Users.Actor(Users.ServerRole.USER, user), user, true, shared, published::add, _ -> {
        }, _ -> {
        }, cutOff::add);
    }

    private GameSession campaign() {
        return campaigns.findAlsoInTrash(river.sessionId()).orElseThrow();
    }

    private Memberships.Member member(ParticipantPrincipal login, UUID signedIn) {
        return memberships.of(List.of(login), signedIn, login.participantId());
    }

    private PlannedSession plan() {
        return planned.saveAndFlush(new PlannedSession(river.sessionId(), Instant.now().plus(Duration.ofDays(3)), 180,
                "Europe/Stockholm", null, Instant.now()));
    }

    @Test
    void theCampaignStaysWithTheGroup_withoutAnOwner() {
        ParticipantPrincipal gm = joinAsGm(anna);
        ParticipantPrincipal guest = join(null);
        members.offerOwnership(owner, olle, river.sessionId(), gm.participantId());
        PlannedSession next = plan();
        Instant before = Instant.now().minusSeconds(1);

        delete(olle, SharedCampaigns.LEAVE);

        assertThat(users.findById(olle)).isEmpty();
        assertThat(campaign().getOwnerUserId()).isNull();
        assertThat(campaign().getOwnerLeftAt()).isAfter(before);
        assertThat(campaign().getOfferedToUserId()).isNull();
        assertThat(participants.findBySessionIdOrderByCreatedAt(river.sessionId())).extracting(Participant::getId)
                .containsExactlyInAnyOrder(gm.participantId(), guest.participantId());
        assertThat(cutOff).containsExactly(owner.participantId());
        assertThat(published).extracting(CampaignEvent::sessionId, told -> told.event().type())
                .contains(tuple(river.sessionId(), EventType.PARTICIPANT_REMOVED));
        assertThat(planned.findById(next.getId()).orElseThrow().canceled()).as("a GM is left to run it").isFalse();
        assertThat(members.campaignsOf(anna)).singleElement().satisfies(row -> {
            assertThat(row.ownerless()).isTrue();
            assertThat(row.gmName()).isNotNull();
            assertThat(row.mayDelete()).isFalse();
            assertThat(row.mayLeave()).isTrue();
        });
    }

    @Test
    void theCampaignGoesForEverybody_whenThatWasChosen() {
        ParticipantPrincipal guest = join(null);

        delete(olle, SharedCampaigns.DELETE);

        assertThat(campaigns.findAlsoInTrash(river.sessionId())).isEmpty();
        assertThat(cutOff).containsExactlyInAnyOrder(owner.participantId(), guest.participantId());
    }

    /** One nobody else is in goes whatever was chosen, and so does one in the trash, others in it or not. */
    @ParameterizedTest
    @NullSource
    @EnumSource(SharedCampaigns.class)
    void aCampaignNobodyElseIsIn_andOneInTheTrash_go(SharedCampaigns shared) {
        SessionInfo trashed = sessions.create(new CreateSessionRequest("Old", null), olle);
        members.join(new JoinSessionRequest(trashed.joinCode(), "Guest", null), null);
        deletion.delete(member(principal(trashed), olle));

        delete(olle, shared);

        assertThat(campaigns.findAlsoInTrash(river.sessionId())).isEmpty();
        assertThat(campaigns.findAlsoInTrash(trashed.sessionId())).isEmpty();
    }

    /** Somebody joined after the dialog was opened, so that it did not ask: nothing changes, nobody is blocked. */
    @Test
    void itIsRefused_whenOthersAreInOneAndNothingWasChosen() {
        join(null);

        refused(() -> delete(olle, null), HttpStatus.CONFLICT, "Choose first");

        assertThat(users.findById(olle).orElseThrow().getStatus()).isEqualTo(UserStatus.APPROVED);
        assertThat(campaign().getOwnerUserId()).isEqualTo(olle);
        assertThat(cutOff).isEmpty();
    }

    @Test
    void thePreviewTellsTheCampaignsOthersAreInApart() {
        SessionInfo alone = sessions.create(new CreateSessionRequest("Alone", null), olle);
        ParticipantPrincipal gm = joinAsGm(anna);
        join(null);
        members.offerOwnership(owner, olle, river.sessionId(), gm.participantId());

        AccountDeletionPreview preview = accounts.preview(new Users.Actor(Users.ServerRole.USER, olle), olle, true);

        String annas = users.findById(anna).orElseThrow().getDisplayName();
        assertThat(preview.ownedCampaigns()).containsExactly(alone.sessionName());
        assertThat(preview.sharedCampaigns())
                .containsExactly(new AccountDeletionPreview.Shared("The River", 1, List.of(annas), annas));
    }

    /** Only the two of them are told of an offer: not an admin who deletes the owner's account. */
    @Test
    void thePreviewTellsAnAdminNothingOfAnOffer() {
        ParticipantPrincipal gm = joinAsGm(anna);
        members.offerOwnership(owner, olle, river.sessionId(), gm.participantId());

        AccountDeletionPreview preview = accounts.preview(new Users.Actor(Users.ServerRole.ADMIN, user("Admin")), olle,
                false);

        String annas = users.findById(anna).orElseThrow().getDisplayName();
        assertThat(preview.sharedCampaigns())
                .containsExactly(new AccountDeletionPreview.Shared("The River", 0, List.of(annas), null));
    }

    /** One message for each deletion, of how many it left; an admin who chose so knows. */
    @Test
    void theAdminsAreToldHowManyWereLeft_whenAUserLeftThem(ApplicationEvents events) {
        join(null);
        SessionInfo second = sessions.create(new CreateSessionRequest("Second", null), olle);
        members.join(new JoinSessionRequest(second.joinCode(), "Guest", null), null);
        sessions.create(new CreateSessionRequest("Alone", null), olle);
        delete(olle, SharedCampaigns.LEAVE);
        assertThat(events.stream(CampaignsLeft.class)).containsExactly(new CampaignsLeft(2));

        SessionInfo annas = sessions.create(new CreateSessionRequest("Anna's", null), anna);
        members.join(new JoinSessionRequest(annas.joinCode(), "Guest", null), null);
        accounts.delete(new Users.Actor(Users.ServerRole.ADMIN, user("Admin")), anna, false, SharedCampaigns.LEAVE,
                published::add, _ -> {
                }, _ -> {
                }, cutOff::add);

        assertThat(campaigns.findAlsoInTrash(annas.sessionId()).orElseThrow().getOwnerUserId()).isNull();
        assertThat(events.stream(CampaignsLeft.class)).hasSize(1);
    }

    /** Without a GM there is nobody to switch in as: a superadmin gives it to somebody first, also to themselves. */
    @Test
    void aSuperadminIsOfferedTheSwitchOnlyWhileItHasAGm() {
        ParticipantPrincipal gm = joinAsGm(anna);
        join(null);
        delete(olle, SharedCampaigns.LEAVE);
        assertThat(asListedForASuperadmin().canOpen()).isTrue();

        members.leave(member(gm, anna), _ -> {
        });

        assertThat(asListedForASuperadmin().canOpen()).isFalse();
        assertThat(asListedForASuperadmin().canDownload()).isTrue();
        refused(() -> sessions.gameMasterToEnter(river.sessionId(), true, null, Optional.empty()), HttpStatus.NOT_FOUND,
                "give it to somebody first");
        sessions.setOwner(river.sessionId(), user("Root"));
        assertThat(asListedForASuperadmin().canOpen()).isTrue();
    }

    private AdminSessionDto asListedForASuperadmin() {
        return sessions.listAll(null, (_, _) -> true, (_, _) -> true).stream()
                .filter(row -> row.id().equals(river.sessionId())).findFirst().orElseThrow();
    }

    /** What an owner does is the admins' now; the game goes on, and a guest can still be let back in. */
    @Test
    void itsGmsRunIt_butDoNotDeleteItOrChooseItsGms() {
        ParticipantPrincipal gm = joinAsGm(anna);
        ParticipantPrincipal guest = join(null);
        ParticipantPrincipal other = join(user("Pat"));
        delete(olle, SharedCampaigns.LEAVE);
        UUID id = river.sessionId();

        refused(() -> deletion.delete(member(gm, anna)), HttpStatus.FORBIDDEN, "owner");
        refused(() -> deletion.preview(member(gm, anna)), HttpStatus.FORBIDDEN, "owner");
        refused(() -> members.setRole(gm, anna, id, other.participantId(), Role.GM), HttpStatus.FORBIDDEN, "no owner");
        refused(() -> members.offerOwnership(gm, anna, id, other.participantId()), HttpStatus.FORBIDDEN, "no owner");
        refused(() -> members.rejoinKeyOf(gm, anna, id, other.participantId()), HttpStatus.FORBIDDEN, "signing in");
        refused(() -> members.rejoinKeyOf(other, null, id, guest.participantId()), HttpStatus.FORBIDDEN, "");

        assertThat(members.rejoinKeyOf(gm, anna, id, guest.participantId()).rejoinKey()).isNotBlank();
        assertThat(members.removeParticipant(gm, anna, id, other.participantId())).isNotEmpty();
    }

    /** A guest who is a GM (from before sign-in was needed) holds more than a player: no key to their place. */
    @Test
    void noGmGetsTheKeyOfAGuestWhoIsAGm() {
        ParticipantPrincipal gm = joinAsGm(anna);
        delete(olle, SharedCampaigns.LEAVE);
        SessionInfo before = sessions.create(new CreateSessionRequest("From before", "Guest GM"), null);
        members.join(new JoinSessionRequest(before.joinCode(), null, null), anna);
        ParticipantPrincipal annas = new ParticipantPrincipal(
                participants.findBySessionIdAndUserId(before.sessionId(), anna).orElseThrow().getId(),
                before.sessionId(), Role.GM);

        refused(() -> members.rejoinKeyOf(annas, anna, before.sessionId(), before.participantId()),
                HttpStatus.FORBIDDEN, "no owner");
        assertThat(gm.isGm()).isTrue();
    }

    @Test
    void itsLastGmMayLeave_whichCallsOffWhatIsPlanned() {
        ParticipantPrincipal gm = joinAsGm(anna);
        UUID pat = user("Pat");
        join(pat);
        delete(olle, SharedCampaigns.LEAVE);
        PlannedSession next = plan();

        members.leave(member(gm, anna), _ -> {
        });

        assertThat(planned.findById(next.getId()).orElseThrow().canceled()).isTrue();
        assertThat(members.campaignsOf(pat)).singleElement().satisfies(row -> {
            assertThat(row.ownerless()).isTrue();
            assertThat(row.gmName()).isNull();
        });
    }

    @Test
    void whatIsPlannedIsCalledOff_whenItsOnlyGmLeavesItToThePlayers() {
        join(null);
        PlannedSession next = plan();

        delete(olle, SharedCampaigns.LEAVE);

        assertThat(planned.findById(next.getId()).orElseThrow().canceled()).isTrue();
    }

    @Test
    void anAdminFindsItFirst_andGivesItToSomebody() {
        ParticipantPrincipal player = join(anna);
        UUID pat = user("Pat");
        join(pat);
        UUID admin = user("Admin");
        long before = sessions.countOwnerless();
        sessions.create(new CreateSessionRequest("Newer", null), anna);
        delete(olle, SharedCampaigns.LEAVE);

        assertThat(sessions.countOwnerless()).isEqualTo(before + 1);
        List<AdminSessionDto> all = sessions.listAll(null, (_, _) -> false, (_, owner) -> owner == null);
        int first = all.stream().map(AdminSessionDto::ownerEmail).toList().lastIndexOf(null);
        assertThat(all.subList(0, first + 1)).allMatch(row -> row.ownerEmail() == null)
                .filteredOn(row -> row.id().equals(river.sessionId())).singleElement().satisfies(row -> {
                    assertThat(row.ownerLeftAt()).isNotNull();
                    assertThat(row.gameMaster()).isNull();
                    assertThat(row.canOpen()).isFalse();
                    assertThat(row.canDownload()).isTrue();
                });
        NewOwnerChoices choices = sessions.newOwnerChoices(river.sessionId(), service.approvedUsers(), admin);
        assertThat(choices.you()).isEqualTo(admin);
        assertThat(choices.users()).extracting(NewOwnerChoices.Choice::id).startsWith(admin).contains(anna, pat);

        sessions.setOwner(river.sessionId(), anna);

        assertThat(campaign().getOwnerUserId()).isEqualTo(anna);
        assertThat(campaign().getOwnerLeftAt()).isNull();
        assertThat(participants.findById(player.participantId()).orElseThrow().getRole()).isEqualTo(Role.GM);
        assertThat(sessions.countOwnerless()).isEqualTo(before);
        assertThat(sessions.newOwnerChoices(river.sessionId(), service.approvedUsers(), admin).users().getFirst().id())
                .as("only of one nobody owns the admin comes first").isEqualTo(pat);
    }

    /** A full campaign answers alike whoever has the email, so that it does not tell who may sign in. */
    @Test
    void aFullCampaignSaysNothingOfAnEmail() {
        for (int i = participants.findBySessionIdOrderByCreatedAt(river.sessionId()).size();
                i < CampaignMembers.MAX_PARTICIPANTS; i++) {
            join(null);
        }
        AppUser blocked = users.findById(anna).orElseThrow();
        blocked.setStatus(UserStatus.BLOCKED);
        users.save(blocked);

        for (String email : List.of(blocked.getEmail(), users.findById(user("Pat")).orElseThrow().getEmail(),
                "nobody-at-all@example.com")) {
            refused(() -> members.addMember(owner, olle, river.sessionId(), email), HttpStatus.BAD_REQUEST,
                    "100 participants");
        }
    }
}
