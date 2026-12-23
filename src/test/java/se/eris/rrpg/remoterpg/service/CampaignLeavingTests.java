package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.ParticipantRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** Leaving a campaign, and archiving it for oneself, from its row on the home page (see AccessControl.md). */
@ApplicationTest
class CampaignLeavingTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    Memberships memberships;
    @Autowired
    ParticipantRepository participants;
    @Autowired
    AppUserRepository users;

    private final List<BoardEvent> published = new ArrayList<>();
    UUID ownerUser;
    UUID aliceUser;
    SessionInfo campaign;
    ParticipantPrincipal owner;
    ParticipantPrincipal alice;
    SessionInfo gus;
    ParticipantPrincipal guest;

    @BeforeEach
    void setUp() {
        ownerUser = user("owner");
        aliceUser = user("alice");
        campaign = sessions.create(new CreateSessionRequest("Kryptan", "Olle"), ownerUser);
        owner = principal(campaign);
        alice = principal(members.join(new JoinSessionRequest(campaign.joinCode(), "Alice", null), aliceUser).info());
        gus = members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", null), null).info();
        guest = principal(gus);
    }

    private UUID user(String name) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        return users.save(new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag)).getId();
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    private Memberships.Member member(ParticipantPrincipal login, UUID signedIn) {
        return memberships.of(List.of(login), signedIn, login.participantId());
    }

    private List<UUID> inIt() {
        return participants.findBySessionIdOrderByCreatedAt(campaign.sessionId()).stream().map(p -> p.getId())
                .toList();
    }

    @Test
    void aPlayerLeaves_theirPlaceIsGone_andTheGmsAreToldTheyLeft() {
        members.leave(member(alice, aliceUser), published::add);

        assertThat(inIt()).containsExactly(owner.participantId(), guest.participantId());
        assertThat(members.loginsOf(List.of(alice), aliceUser)).isEmpty();
        assertThat(published).extracting(BoardEvent::type).endsWith(EventType.PARTICIPANT_REMOVED,
                EventType.PARTICIPANT_LEFT);
        assertThat(published.getLast().participant().id()).isEqualTo(alice.participantId());
    }

    @Test
    void aGuestsRejoinKeyStopsWorking() {
        members.leave(member(guest, null), published::add);

        assertThat(members.join(new JoinSessionRequest(campaign.joinCode(), "Gus", gus.rejoinKey()), null).info()
                .participantId()).as("a new place").isNotEqualTo(guest.participantId());
    }

    @Test
    void theOwnerHandsItOverFirst_aCoGmMayLeave() {
        refused(() -> members.leave(member(owner, ownerUser), published::add), HttpStatus.BAD_REQUEST,
                "make another GM its owner first");
        members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);

        members.leave(member(alice, aliceUser), published::add);

        assertThat(inIt()).containsExactly(owner.participantId(), guest.participantId());
    }

    @Test
    void theOnlyGmOfACampaignNobodyOwnsStays() {
        SessionInfo open = sessions.create(new CreateSessionRequest("Open", "Gm"), null);
        ParticipantPrincipal gm = principal(open);
        ParticipantPrincipal pat = principal(
                members.join(new JoinSessionRequest(open.joinCode(), "Pat", null), null).info());

        refused(() -> members.leave(member(gm, null), published::add), HttpStatus.BAD_REQUEST, "no other GM");
        members.setRole(gm, null, open.sessionId(), pat.participantId(), Role.GM);
        members.leave(member(gm, null), published::add);

        assertThat(members.loginsOf(List.of(gm, pat), null)).singleElement()
                .satisfies(info -> assertThat(info.mayLeave()).as("the only GM now").isFalse());
    }

    /** A browser only logged in to a user's place, their sign-in gone, does not give it up for them. */
    @Test
    void aUsersPlaceTakesTheirSignIn() {
        refused(() -> members.leave(member(alice, null), published::add), HttpStatus.FORBIDDEN, "Sign in");

        assertThat(inIt()).contains(alice.participantId());
        assertThat(published).isEmpty();
    }

    /** Nor does it move the campaign on their list. */
    @Test
    void aUsersListTakesTheirSignIn() {
        refused(() -> members.archive(member(alice, null), true), HttpStatus.FORBIDDEN, "Sign in");

        assertThat(members.loginsOf(List.of(alice), null)).singleElement()
                .satisfies(info -> assertThat(info.mayArchive()).isFalse());
        assertThat(members.loginsOf(List.of(alice), aliceUser)).singleElement().satisfies(info -> {
            assertThat(info.mayArchive()).isTrue();
            assertThat(info.archived()).isFalse();
        });
        assertThat(members.loginsOf(List.of(guest), null)).singleElement()
                .satisfies(info -> assertThat(info.mayArchive()).isTrue());
    }

    @Test
    void theListSaysWhoMayLeave() {
        assertThat(members.loginsOf(List.of(owner), ownerUser)).singleElement()
                .satisfies(info -> assertThat(info.mayLeave()).isFalse());
        assertThat(members.loginsOf(List.of(alice), aliceUser)).singleElement()
                .satisfies(info -> assertThat(info.mayLeave()).isTrue());
        assertThat(members.loginsOf(List.of(alice, guest), null)).extracting(SessionInfo::mayLeave)
                .containsExactlyInAnyOrder(false, true);
    }

    @Test
    void archivingIsOnesOwn() {
        members.archive(member(guest, null), true);

        assertThat(members.loginsOf(List.of(guest), null)).singleElement()
                .satisfies(info -> assertThat(info.archived()).isTrue());
        assertThat(members.loginsOf(List.of(owner), ownerUser)).singleElement()
                .satisfies(info -> assertThat(info.archived()).isFalse());

        members.archive(member(guest, null), false);
        assertThat(members.loginsOf(List.of(guest), null)).singleElement()
                .satisfies(info -> assertThat(info.archived()).isFalse());
    }
}
