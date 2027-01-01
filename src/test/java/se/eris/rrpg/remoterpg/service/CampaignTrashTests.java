package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.AccountDeletionPreview;
import se.eris.rrpg.remoterpg.dto.AdminTrashedCampaign;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.dto.TrashedCampaign;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.security.UserAccess;
import se.eris.rrpg.remoterpg.store.PlayState;
import se.eris.rrpg.remoterpg.store.StoreProbe;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.data.Offset.offset;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * The trash of deleted campaigns (see AccessControl.md): nothing reaches a campaign there, restoring it brings all of it
 * back, and it goes for good after its time, or when whoever may delete it says so.
 */
@ApplicationTest
class CampaignTrashTests {

    private static final String NOT_THERE = "not in the trash";

    @Autowired
    CampaignTrash trash;
    @Autowired
    CampaignDeletion deletion;
    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    Memberships memberships;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    PlannedSessionRepository planned;
    @Autowired
    AppUserRepository users;
    @Autowired
    UserAccess access;
    @Autowired
    CalendarFeeds feeds;
    @Autowired
    AccountDeletion accounts;
    @Autowired
    ArchiveService archives;
    @Autowired
    PlayState state;

    String tag;
    UUID ownerUser;
    UUID aliceUser;
    SessionInfo campaign;
    ParticipantPrincipal owner;
    ParticipantPrincipal alice;
    ParticipantPrincipal guest;
    String guestsRejoinKey;

    @BeforeEach
    void setUp() {
        tag = UUID.randomUUID().toString().substring(0, 8);
        ownerUser = user("owner");
        aliceUser = user("alice");
        campaign = sessions.create(new CreateSessionRequest("Kryptan " + tag, "Olle"), ownerUser);
        owner = principal(campaign);
        alice = principal(members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), aliceUser).info());
        SessionInfo gus = members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", null), null).info();
        guest = principal(gus);
        guestsRejoinKey = gus.rejoinKey();
    }

    private UUID user(String name) {
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(UserStatus.APPROVED);
        return users.save(user).getId();
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    private Memberships.Member live(ParticipantPrincipal login, UUID signedIn) {
        return memberships.of(List.of(login), signedIn, login.participantId());
    }

    private Memberships.Member trashed(ParticipantPrincipal login, UUID signedIn) {
        return memberships.inTrash(List.of(login), signedIn, login.participantId());
    }

    private void delete() {
        deletion.delete(live(owner, ownerUser));
    }

    private boolean exists() {
        return campaigns.findAlsoInTrash(campaign.sessionId()).isPresent();
    }

    private void trashedSince(Instant when) {
        state.inCampaignTurn(campaign.sessionId(), () -> {
            campaigns.findInTrash(campaign.sessionId()).orElseThrow().setTrashedAt(when);
            return when;
        }, _ -> {
        });
    }

    /** Every way in: the home page's list, a place, a login, the invitation, the rejoin key, and the lookups by id. */
    @Test
    void nothingReachesACampaignInTheTrash() {
        Map<UUID, UserAccess.KeptWith> logins = Map.of(guest.participantId(), new UserAccess.KeptWith(null, 0));
        assertThat(access.working(logins)).containsExactly(guest.participantId());

        delete();

        assertThat(members.loginsOf(List.of(owner), ownerUser)).isEmpty();
        assertThat(members.loginsOf(List.of(alice), aliceUser)).isEmpty();
        assertThat(members.loginsOf(List.of(guest), null)).isEmpty();
        assertThat(memberships.all(List.of(guest), aliceUser)).isEmpty();
        refused(() -> live(owner, ownerUser), HttpStatus.NOT_FOUND, "Not your campaign");
        assertThat(access.working(logins)).isEmpty();
        assertThat(access.workingInTrash(logins)).containsExactly(guest.participantId());
        refused(() -> members.invite(campaign.joinCode()), HttpStatus.NOT_FOUND, "");
        refused(() -> members.join(new JoinSessionRequest(campaign.joinCode(), "New", null), null),
                HttpStatus.NOT_FOUND, "");
        refused(() -> members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", guestsRejoinKey), null),
                HttpStatus.NOT_FOUND, "");
        assertThat(campaigns.findById(campaign.sessionId())).isEmpty();
        assertThat(campaigns.existsById(campaign.sessionId())).isFalse();
        assertThat(campaigns.findCommitted(List.of(campaign.sessionId()))).isEmpty();
        assertThat(campaigns.findAllByOrderByCreatedAtDesc()).extracting(c -> c.getId())
                .doesNotContain(campaign.sessionId());
        assertThat(participants.findById(guest.participantId())).isEmpty();
        assertThat(participants.findByIdAside(guest.participantId())).isEmpty();
        assertThat(participants.findOutOfTrash(guest.participantId(), campaign.sessionId())).isEmpty();
        refused(() -> members.ownParticipant(ownerUser, campaign.participantId()), HttpStatus.NOT_FOUND,
                "Not your campaign");
        assertThat(participants.findCommitted(List.of(guest.participantId()))).isEmpty();
        refused(() -> archives.exportName(campaign.sessionId()), HttpStatus.NOT_FOUND, "");
    }

    /** One deleted for good is found no more, in a transaction or outside one, nor kept in memory for the asking. */
    @Test
    void oneDeletedForGoodIsNotFound() {
        delete();
        trash.deleteForGood(campaign.sessionId());

        assertThat(campaigns.findAlsoInTrash(campaign.sessionId())).isEmpty();
        state.inNewTransaction(() -> assertThat(campaigns.findAlsoInTrash(campaign.sessionId())).isEmpty());
        assertThat(state.aside(() -> campaigns.findAlsoInTrash(campaign.sessionId()))).isEmpty();
        assertThat(StoreProbe.loaded(state, campaign.sessionId())).isFalse();
    }

    /** A new campaign never gets the code of one in the trash, which has it again when it is restored. */
    @Test
    void itsInvitationCodeStaysTaken() {
        delete();

        assertThat(campaigns.existsByJoinCode(campaign.joinCode())).isTrue();
    }

    @Test
    void restoringBringsEverybodyAndEverythingBack_andItsRowOutOfTheArchive() {
        String calendar = feeds.address(live(guest, null), new UserAccess.KeptWith(null, 0)).path()
                .replaceAll(".*key=", "");
        PlannedSession session = planned.saveAndFlush(new PlannedSession(campaign.sessionId(),
                Instant.now().plus(Duration.ofDays(3)), 180, "Europe/Stockholm", null, Instant.now()));
        members.archive(live(owner, ownerUser), true);
        members.archive(live(alice, aliceUser), true);

        delete();
        assertThat(feeds.render(calendar, null)).doesNotContain(session.getId().toString());
        trash.restore(trashed(owner, ownerUser));

        assertThat(feeds.render(calendar, null)).contains(session.getId().toString());
        assertThat(members.loginsOf(List.of(owner), ownerUser)).singleElement()
                .satisfies(info -> assertThat(info.archived()).isFalse());
        assertThat(members.loginsOf(List.of(alice), aliceUser)).singleElement()
                .satisfies(info -> assertThat(info.archived()).as("only the restorer's own").isTrue());
        assertThat(members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", guestsRejoinKey), null).info()
                .participantId()).isEqualTo(guest.participantId());
        assertThat(trash.of(List.of(owner), ownerUser)).isEmpty();
        refused(() -> trashed(owner, ownerUser), HttpStatus.NOT_FOUND, "Not your campaign");
    }

    @Test
    void theTrashIsShownToWhoeverMayDelete() {
        Instant before = Instant.now().minusSeconds(1);
        delete();

        assertThat(trash.of(List.of(owner), ownerUser)).singleElement().satisfies(row -> {
            assertThat(row.participantId()).isEqualTo(owner.participantId());
            assertThat(row.name()).isEqualTo(campaign.sessionName());
            assertThat(row.trashedAt()).isAfter(before);
            assertThat(row.goneAt()).isEqualTo(row.trashedAt().plus(Duration.ofDays(30)));
            assertThat(row.byAdmin()).isFalse();
            assertThat(row.others()).isTrue();
        });
        assertThat(trash.of(List.of(owner), null)).as("the login without the owner's sign-in").isEmpty();
        assertThat(trash.of(List.of(alice), aliceUser)).isEmpty();
        assertThat(trash.of(List.of(guest), null)).isEmpty();
    }

    @Test
    void aGuestGmOfACampaignNobodyOwnsHasATrashToo() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Open " + tag, "Gm"), null);
        ParticipantPrincipal gm = principal(open);
        deletion.delete(live(gm, null));

        assertThat(trash.of(List.of(gm), null)).singleElement().extracting(TrashedCampaign::others).isEqualTo(false);
        trash.restore(trashed(gm, null));

        assertThat(campaigns.existsById(open.sessionId())).isTrue();
    }

    @Test
    void nobodyElseRestoresIt_downloadsIt_orDeletesItForGood() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        delete();

        for (Memberships.Member member : List.of(trashed(alice, aliceUser), trashed(guest, null),
                trashed(owner, null))) {
            refused(() -> trash.restore(member), HttpStatus.FORBIDDEN, "Only the campaign's owner");
            refused(() -> trash.requireMayDownload(member), HttpStatus.FORBIDDEN, "Only the campaign's owner");
            refused(() -> trash.deleteForGood(member), HttpStatus.FORBIDDEN, "Only the campaign's owner");
        }
        refused(() -> memberships.inTrash(List.of(), user("stranger"), owner.participantId()), HttpStatus.NOT_FOUND,
                "Not your campaign");
        assertThat(exists()).isTrue();
    }

    @Test
    void oneAnAdminDeletedOnlyAnAdminRestores() {
        deletion.delete(campaign.sessionId(), true);

        assertThat(trash.of(List.of(owner), ownerUser)).singleElement().extracting(TrashedCampaign::byAdmin)
                .isEqualTo(true);
        Memberships.Member member = trashed(owner, ownerUser);
        refused(() -> trash.restore(member), HttpStatus.FORBIDDEN, "An admin of this server deleted");
        refused(() -> trash.requireMayDownload(member), HttpStatus.FORBIDDEN, "An admin of this server deleted");
        refused(() -> trash.deleteForGood(member), HttpStatus.FORBIDDEN, "An admin of this server deleted");

        trash.restore(campaign.sessionId());
        delete();
        assertThat(trash.of(List.of(owner), ownerUser)).singleElement().extracting(TrashedCampaign::byAdmin)
                .as("deleted by its owner this time").isEqualTo(false);
    }

    @Test
    void anAdminSeesWhoseTheyAre_andDeletesOneForGood() {
        delete();

        AdminTrashedCampaign row = trash.all().stream().filter(c -> c.id().equals(campaign.sessionId())).findFirst()
                .orElseThrow();
        assertThat(row.name()).isEqualTo(campaign.sessionName());
        assertThat(row.owner()).isEqualTo("owner-" + tag + "@example.com");
        assertThat(row.participants()).isEqualTo(3);
        assertThat(row.byAdmin()).isFalse();
        trash.deleteForGood(campaign.sessionId());

        assertThat(exists()).isFalse();
    }

    @Test
    void deletingForGoodTakesOnlyWhatIsInTheTrash() {
        refused(() -> trash.deleteForGood(campaign.sessionId()), HttpStatus.NOT_FOUND, NOT_THERE);
        refused(() -> trash.restore(campaign.sessionId()), HttpStatus.NOT_FOUND, NOT_THERE);
        delete();
        Memberships.Member asLetIn = trashed(owner, ownerUser);
        trash.restore(asLetIn);

        refused(() -> trash.deleteForGood(asLetIn), HttpStatus.NOT_FOUND, NOT_THERE);
        assertThat(exists()).as("restored in another tab meanwhile").isTrue();

        delete();
        trash.deleteForGood(asLetIn);
        assertThat(exists()).isFalse();
        assertThat(participants.findCommittedInTrash(List.of(guest.participantId()))).isEmpty();
    }

    /** Its services each look the campaign up themselves, and find it for this download only. */
    @Test
    void itsArchiveCanBeDownloadedFromTheTrash() throws IOException {
        ByteArrayOutputStream before = new ByteArrayOutputStream();
        archives.export(campaign.sessionId(), before);
        delete();
        ByteArrayOutputStream zip = new ByteArrayOutputStream();

        assertThat(trash.requireMayDownload(trashed(owner, ownerUser))).isEqualTo(campaign.sessionName());
        trash.export(campaign.sessionId(), zip);

        assertThat(zip.toByteArray()).startsWith('P', 'K');
        assertThat(zip.size()).isCloseTo(before.size(), offset(50));
        assertThat(campaigns.findById(campaign.sessionId())).as("out of reach again").isEmpty();
    }

    @Test
    void itGoesForGoodAfterThirtyDays() {
        delete();
        trashedSince(Instant.now().minus(TrashTimes.CAMPAIGNS).plus(Duration.ofHours(1)));
        trash.empty();
        assertThat(exists()).isTrue();

        trashedSince(Instant.now().minus(TrashTimes.CAMPAIGNS).minus(Duration.ofHours(1)));
        trash.empty();
        assertThat(exists()).isFalse();
    }

    @Test
    void anAccountGoesWithItsCampaignsInTheTrash_andItsPlacesInOthers() {
        delete();
        Users.Actor aliceSelf = new Users.Actor(Users.ServerRole.USER, aliceUser);
        Users.Actor ownerSelf = new Users.Actor(Users.ServerRole.USER, ownerUser);

        accounts.delete(aliceSelf, aliceUser, true, null, _ -> {
        }, _ -> {
        }, _ -> {
        }, _ -> {
        });
        assertThat(participants.findCommittedInTrash(List.of(alice.participantId(), guest.participantId())))
                .containsOnlyKeys(guest.participantId());

        AccountDeletionPreview preview = accounts.preview(ownerSelf, ownerUser, true);
        assertThat(preview.ownedCampaigns()).isEmpty();
        assertThat(preview.trashedCampaigns()).containsExactly(campaign.sessionName());
        accounts.delete(ownerSelf, ownerUser, true, null, _ -> {
        }, _ -> {
        }, _ -> {
        }, _ -> {
        });
        assertThat(users.findById(ownerUser)).isEmpty();
        assertThat(exists()).isFalse();
    }
}
