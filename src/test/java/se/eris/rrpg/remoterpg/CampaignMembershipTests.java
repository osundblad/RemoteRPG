package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Campaigns and their members who sign in with Google (see AccessControl.md), next to guests. */
@ApplicationTest
class CampaignMembershipTests {

    @Autowired
    SessionService sessions;

    @Autowired
    CampaignMembers members;
    @Autowired
    AppUserRepository users;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    PlayState playState;

    UUID olle;
    UUID alice;

    private UUID user(String email) {
        return users.save(new AppUser(email, email, "User " + UUID.randomUUID().toString().substring(0, 8))).getId();
    }

    @BeforeEach
    void setUp() {
        olle = user("olle@example.com");
        alice = user("alice@example.com");
    }

    private UUID userOf(UUID participantId) {
        return participants.findById(participantId).orElseThrow().getUserId();
    }

    @Test
    void theUserWhoCreatesACampaignOwnsItAndIsItsGm() {
        SessionInfo created = sessions.create(new CreateSessionRequest("Mine", "Olle"), olle);

        assertThat(campaigns.findById(created.sessionId()).orElseThrow().getOwnerUserId()).isEqualTo(olle);
        assertThat(userOf(created.participantId())).isEqualTo(olle);
        assertThat(members.campaignsOf(olle)).extracting(SessionInfo::sessionId, SessionInfo::role)
                .containsExactly(tuple(created.sessionId(), Role.GM));
    }

    @Test
    void aGuestCreatesACampaignNobodyOwns() {
        SessionInfo created = sessions.create(new CreateSessionRequest("Guest's", "Gus"), null);

        assertThat(campaigns.findById(created.sessionId()).orElseThrow().getOwnerUserId()).isNull();
        assertThat(userOf(created.participantId())).isNull();
    }

    @Test
    void aUserWhoJoinsAgainGetsTheirOwnParticipantBack_withoutARejoinKey() {
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Table", "Olle"), olle);

        SessionInfo first = members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), alice).info();
        SessionInfo again = members.join(new JoinSessionRequest(campaign.joinCode(), "Ali", null), alice).info();

        assertThat(again.participantId()).isEqualTo(first.participantId());
        // A signed-in user is shown by their display name, whatever they type.
        assertThat(again.displayName()).isEqualTo(first.displayName()).isNotEqualTo("Ali");
        assertThat(members.campaignsOf(alice)).extracting(SessionInfo::participantId)
                .containsExactly(first.participantId());
    }

    @Test
    void aGuestWhoSignsInAndJoinsWithTheirRejoinKeyBecomesTheirs() {
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Table", "Olle"), olle);
        SessionInfo guest = members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), null).info();
        assertThat(userOf(guest.participantId())).isNull();

        SessionInfo signedIn = members.join(
                new JoinSessionRequest(campaign.joinCode(), "Alice", guest.rejoinKey()), alice).info();

        assertThat(signedIn.participantId()).isEqualTo(guest.participantId());
        assertThat(userOf(guest.participantId())).isEqualTo(alice);
    }

    @Test
    void aGuestJoinsWithoutAnyUser() {
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Table", "Olle"), olle);

        SessionInfo guest = members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", null), null).info();

        assertThat(userOf(guest.participantId())).isNull();
        assertThat(members.campaignsOf(olle)).hasSize(1);
    }

    @Test
    void aUserLogsInAsTheirOwnParticipantOnly() {
        SessionInfo campaign = sessions.create(new CreateSessionRequest("Table", "Olle"), olle);

        ParticipantPrincipal own = members.ownParticipant(olle, campaign.participantId());
        assertThat(own.participantId()).isEqualTo(campaign.participantId());
        assertThat(own.isGm()).isTrue();
        refused(() -> members.ownParticipant(alice, campaign.participantId()),
                HttpStatus.NOT_FOUND, "Not your campaign");
        refused(() -> members.ownParticipant(null, campaign.participantId()),
                HttpStatus.NOT_FOUND, "Not your campaign");
    }

    /** A campaign someone imports gets a game master named as in their campaign login, else as their user. */
    @Test
    void anImportersNameIsTheirLoginsName_elseTheirUsers_elseGameMaster() {
        SessionInfo guests = sessions.create(new CreateSessionRequest("Guest's", "Gus"), null);
        ParticipantPrincipal gus = new ParticipantPrincipal(guests.participantId(), guests.sessionId(), Role.GM);

        assertThat(members.importerName(gus, olle)).isEqualTo("Gus");
        assertThat(members.importerName(null, olle)).isEqualTo(users.findById(olle).orElseThrow().getDisplayName());
        assertThat(members.importerName(null, null)).isEqualTo("Game Master");
    }

    /**
     * Who switches in to a campaign as its game master: a superadmin as its GM, changing nothing; its owner as their
     * own participant; in a campaign nobody owns, a GM of it as themselves.
     */
    @Test
    void whoEntersACampaignAsItsGameMaster() {
        SessionInfo owned = sessions.create(new CreateSessionRequest("Mine", "Olle"), olle);
        SessionInfo guests = sessions.create(new CreateSessionRequest("Guest's", "Gus"), null);
        ParticipantPrincipal gus = new ParticipantPrincipal(guests.participantId(), guests.sessionId(), Role.GM);

        SessionService.OwnerChange bySuperadmin = sessions.gameMasterToEnter(owned.sessionId(), true, null,
                Optional.empty());
        assertThat(bySuperadmin.gameMaster().participantId()).isEqualTo(owned.participantId());
        assertThat(bySuperadmin.events()).isEmpty();
        assertThat(sessions.gameMasterToEnter(guests.sessionId(), true, null, Optional.empty()).gameMaster()
                .participantId()).isEqualTo(guests.participantId());

        assertThat(sessions.gameMasterToEnter(owned.sessionId(), false, null, Optional.empty()).gameMaster()
                .participantId()).isEqualTo(owned.participantId());
        assertThat(sessions.gameMasterToEnter(guests.sessionId(), false, null, Optional.of(gus)).gameMaster()
                .participantId()).isEqualTo(guests.participantId());
    }

    /** A campaign of before owners were always GMs: its owner a player, and no GM. */
    @Test
    void withoutAGmOnlyTheOwnerSwitchesIn_aSuperadminToo() {
        SessionInfo owned = sessions.create(new CreateSessionRequest("Mine", "Olle"), olle);
        UUID id = owned.sessionId();
        playState.inNewTransaction(() -> participants.findById(owned.participantId()).orElseThrow()
                .setRole(Role.PLAYER));

        assertThat(offeredTheSwitch(id, null)).isFalse();
        assertThat(offeredTheSwitch(id, UUID.randomUUID())).isFalse();
        refused(() -> sessions.gameMasterToEnter(id, true, null, Optional.empty()), HttpStatus.NOT_FOUND,
                "no game master");

        assertThat(offeredTheSwitch(id, olle)).isTrue();
        assertThat(sessions.gameMasterToEnter(id, true, olle, Optional.empty()).gameMaster().participantId())
                .isEqualTo(owned.participantId());
        assertThat(offeredTheSwitch(id, null)).isTrue();
    }

    private boolean offeredTheSwitch(UUID campaign, UUID user) {
        return sessions.listAll(user, (_, _) -> true, (_, _) -> true).stream()
                .filter(row -> row.id().equals(campaign)).findFirst().orElseThrow().canOpen();
    }
}
