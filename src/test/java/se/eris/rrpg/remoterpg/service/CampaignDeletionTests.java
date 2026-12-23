package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.PlannedSession;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CampaignDeletionPreview;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.PlannedSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.ws.PresenceService;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/**
 * Deleting a campaign from its row on the home page (see AccessControl.md): only its owner, signed in, or a GM of a
 * campaign nobody owns; and what the dialog is told goes with it.
 */
@ApplicationTest
class CampaignDeletionTests {

    private static final String REFUSED = "Only the campaign's owner";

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
    PlannedSessionRepository planned;
    @Autowired
    AppUserRepository users;
    @Autowired
    PresenceService presence;

    UUID ownerUser;
    UUID aliceUser;
    SessionInfo campaign;
    ParticipantPrincipal owner;
    ParticipantPrincipal alice;
    ParticipantPrincipal guest;

    @BeforeEach
    void setUp() {
        ownerUser = user("owner");
        aliceUser = user("alice");
        campaign = sessions.create(new CreateSessionRequest("Kryptan", "Olle"), ownerUser);
        owner = principal(campaign);
        alice = principal(members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), aliceUser).info());
        guest = principal(members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", null), null).info());
    }

    private UUID user(String name) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        return users.save(new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag)).getId();
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    /** The place as the browser with the campaign login reaches it, signed in as the user (null: as nobody). */
    private Memberships.Member member(ParticipantPrincipal login, UUID signedIn) {
        return memberships.of(List.of(login), signedIn, login.participantId());
    }

    private boolean exists() {
        return campaigns.existsById(campaign.sessionId());
    }

    @Test
    void theOwnerDeletesIt_andEverybodyInItIsCutOff() {
        assertThat(deletion.delete(member(owner, ownerUser))).containsExactlyInAnyOrder(owner.participantId(),
                alice.participantId(), guest.participantId());

        assertThat(exists()).isFalse();
    }

    @Test
    void aGmWhoDoesNotOwnIt_aPlayer_andTheOwnersPlaceWithoutTheirSignIn_mayNot() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);

        for (Memberships.Member member : List.of(member(alice, aliceUser), member(guest, null), member(owner, null),
                member(owner, aliceUser))) {
            refused(() -> deletion.preview(member), HttpStatus.FORBIDDEN, REFUSED);
            refused(() -> deletion.requireMayDelete(member), HttpStatus.FORBIDDEN, REFUSED);
            refused(() -> deletion.delete(member), HttpStatus.FORBIDDEN, REFUSED);
        }
        assertThat(exists()).isTrue();
    }

    /** Told in the campaign's turn, not from the place as it was read when the request came in. */
    @Test
    void anOwnerWhoHandedItOverMeanwhileIsRefused() {
        Memberships.Member asLetIn = member(owner, ownerUser);
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        members.transferOwnership(owner, ownerUser, campaign.sessionId(), alice.participantId());

        refused(() -> deletion.delete(asLetIn), HttpStatus.FORBIDDEN, REFUSED);
        assertThat(exists()).isTrue();
    }

    @Test
    void anyGmOfACampaignNobodyOwnsDeletesIt_butNoPlayer() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Open", "Gm"), null);
        ParticipantPrincipal player = principal(
                members.join(new JoinSessionRequest(open.joinCode(), "Pat", null), null).info());

        refused(() -> deletion.delete(member(player, null)), HttpStatus.FORBIDDEN, REFUSED);
        deletion.delete(member(principal(open), null));

        assertThat(campaigns.existsById(open.sessionId())).isFalse();
    }

    @Test
    void tellsWhoElseIsInIt_whoIsOnTheBoard_andTheNextSession() {
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        plan(now.minus(Duration.ofDays(1)), false);
        plan(now.plus(Duration.ofDays(1)), true);
        plan(now.plus(Duration.ofDays(2)), false);
        plan(now.plus(Duration.ofDays(9)), false);
        presence.ping(campaign.sessionId(), alice.participantId(), false);

        CampaignDeletionPreview preview = deletion.preview(member(owner, ownerUser));

        assertThat(preview.name()).isEqualTo("Kryptan");
        assertThat(preview.others()).extracting(CampaignDeletionPreview.Member::onBoard).containsExactly(true, false);
        assertThat(preview.others()).last().extracting(CampaignDeletionPreview.Member::name).isEqualTo("Gus");
        assertThat(preview.nextSession()).isEqualTo(now.plus(Duration.ofDays(2)));
    }

    @Test
    void anEmptyCampaignHasNobodyElseAndNoSession() {
        SessionInfo empty = sessions.create(new CreateSessionRequest("Test", "Olle"), ownerUser);

        CampaignDeletionPreview preview = deletion.preview(member(principal(empty), ownerUser));

        assertThat(preview.others()).isEmpty();
        assertThat(preview.nextSession()).isNull();
    }

    /** The home page offers it by this: also to an owner whose browser entered as a player, never to a co-GM. */
    @Test
    void theListOfCampaignsSaysWhoMayDelete() {
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);
        ParticipantPrincipal ownerAsPlayer =
                new ParticipantPrincipal(owner.participantId(), owner.sessionId(), Role.GM, true);
        SessionInfo open = sessions.create(new CreateSessionRequest("Open", "Gm"), null);

        assertThat(members.loginsOf(List.of(), ownerUser)).singleElement()
                .satisfies(info -> assertThat(info.mayDelete()).isTrue());
        assertThat(members.loginsOf(List.of(ownerAsPlayer), ownerUser)).singleElement().satisfies(info -> {
            assertThat(info.role()).isEqualTo(Role.PLAYER);
            assertThat(info.mayDelete()).isTrue();
        });
        assertThat(members.loginsOf(List.of(alice), aliceUser)).singleElement()
                .satisfies(info -> assertThat(info.mayDelete()).isFalse());
        assertThat(members.loginsOf(List.of(guest, principal(open)), null)).extracting(SessionInfo::mayDelete)
                .containsExactly(false, true);
    }

    private void plan(Instant start, boolean canceled) {
        PlannedSession session = new PlannedSession(campaign.sessionId(), start, 180, "Europe/Stockholm", null,
                Instant.now());
        if (canceled) {
            session.cancel(Instant.now());
        }
        planned.saveAndFlush(session);
    }
}
