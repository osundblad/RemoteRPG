package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.ApplicationTest;
import se.eris.rrpg.remoterpg.domain.AppUser;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.domain.UserStatus;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.CreateSessionRequest;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.JoinSessionRequest;
import se.eris.rrpg.remoterpg.dto.OwnerOffer;
import se.eris.rrpg.remoterpg.dto.SessionInfo;
import se.eris.rrpg.remoterpg.repository.AppUserRepository;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;

/** A campaign offered to another GM, who takes it or not, before it is theirs (see AccessControl.md). */
@ApplicationTest
class OwnerOfferTests {

    private static final String NO_LONGER = "The campaign is no longer offered to you";

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    Memberships memberships;
    @Autowired
    CampaignDeletion deletion;
    @Autowired
    CampaignTrash trash;
    @Autowired
    BoardSnapshots boards;
    @Autowired
    GameSessionRepository campaigns;
    @Autowired
    AppUserRepository users;

    private final List<BoardEvent> published = new ArrayList<>();
    UUID ownerUser;
    UUID aliceUser;
    UUID bobUser;
    SessionInfo campaign;
    ParticipantPrincipal owner;
    ParticipantPrincipal alice;
    ParticipantPrincipal bob;

    @BeforeEach
    void setUp() {
        ownerUser = user("owner", UserStatus.APPROVED);
        aliceUser = user("alice", UserStatus.APPROVED);
        bobUser = user("bob", UserStatus.APPROVED);
        campaign = sessions.create(new CreateSessionRequest("Kryptan", "Olle"), ownerUser);
        owner = principal(campaign);
        alice = gm(aliceUser);
        bob = gm(bobUser);
    }

    private UUID user(String name, UserStatus status) {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        AppUser user = new AppUser(name + "-" + tag + "@example.com", name, name + " " + tag);
        user.setStatus(status);
        return users.save(user).getId();
    }

    private void setStatus(UUID userId, UserStatus status) {
        AppUser user = users.findById(userId).orElseThrow();
        user.setStatus(status);
        users.save(user);
    }

    private static ParticipantPrincipal principal(SessionInfo info) {
        return new ParticipantPrincipal(info.participantId(), info.sessionId(), info.role());
    }

    /** The user in the campaign, made a GM of it by its owner. */
    private ParticipantPrincipal gm(UUID userId) {
        ParticipantPrincipal joined = principal(
                members.join(new JoinSessionRequest(campaign.joinCode(), "Gm", null), userId).info());
        members.setRole(owner, ownerUser, campaign.sessionId(), joined.participantId(), Role.GM);
        return new ParticipantPrincipal(joined.participantId(), joined.sessionId(), Role.GM);
    }

    private Memberships.Member member(ParticipantPrincipal login, UUID signedIn) {
        return memberships.of(List.of(login), signedIn, login.participantId());
    }

    private List<BoardEvent> offerTo(ParticipantPrincipal to) {
        return members.offerOwnership(owner, ownerUser, campaign.sessionId(), to.participantId());
    }

    private UUID ownerNow() {
        return campaigns.findAlsoInTrash(campaign.sessionId()).orElseThrow().getOwnerUserId();
    }

    private UUID offeredTo() {
        return campaigns.findAlsoInTrash(campaign.sessionId()).orElseThrow().getOfferedToUserId();
    }

    private boolean offeredAtHome(UUID userId) {
        return members.campaignsOf(userId).getFirst().offered();
    }

    private OwnerOffer onTheBoardOf(ParticipantPrincipal viewer) {
        return boards.snapshot(viewer, campaign.sessionId(), false, null).offer();
    }

    @Test
    void anOfferChangesNothingUntilItIsAccepted_thenTheCampaignIsTheirs() {
        offerTo(alice);

        assertThat(ownerNow()).isEqualTo(ownerUser);
        refused(() -> deletion.delete(member(alice, aliceUser)), HttpStatus.FORBIDDEN, "owner");

        members.acceptOffer(member(alice, aliceUser), published::add);

        assertThat(ownerNow()).isEqualTo(aliceUser);
        assertThat(offeredTo()).isNull();
        assertThat(published).filteredOn(e -> e.type() == EventType.PARTICIPANT_UPDATED)
                .extracting(e -> e.participant().id(), e -> e.participant().owner(), e -> e.participant().role())
                .containsExactly(tuple(owner.participantId(), false, Role.GM),
                        tuple(alice.participantId(), true, Role.GM));
        assertThat(sessions.ownsOrRuns(owner, campaign.sessionId())).isFalse();
    }

    /** Nobody else learns of it: not the other GMs, nor by the list of people. */
    @Test
    void onlyTheOwnerAndTheOneItIsOfferedToAreTold() {
        List<BoardEvent> events = offerTo(alice);

        assertThat(events).extracting(BoardEvent::type).containsExactly(EventType.OWNER_OFFER);
        assertThat(events.getFirst().privately())
                .extracting(BoardEvent.Private::participantId, to -> to.event().offer())
                .containsExactlyInAnyOrder(
                        tuple(owner.participantId(), new OwnerOffer(alice.participantId(), false)),
                        tuple(alice.participantId(), new OwnerOffer(alice.participantId(), false)));
        assertThat(events.getFirst().offer()).isNull();
        assertThat(onTheBoardOf(owner)).isEqualTo(new OwnerOffer(alice.participantId(), false));
        assertThat(onTheBoardOf(alice)).isEqualTo(new OwnerOffer(alice.participantId(), false));
        assertThat(onTheBoardOf(bob)).isNull();
        assertThat(offeredAtHome(aliceUser)).isTrue();
        assertThat(offeredAtHome(bobUser)).isFalse();
        assertThat(offeredAtHome(ownerUser)).isFalse();
    }

    @Test
    void whoSaysNoStaysAGm_andTheOwnerMayOfferItAgain() {
        offerTo(alice);

        members.declineOffer(member(alice, aliceUser), published::add);

        assertThat(ownerNow()).isEqualTo(ownerUser);
        assertThat(published).singleElement().satisfies(event -> assertThat(event.privately())
                .extracting(BoardEvent.Private::participantId, to -> to.event().offer())
                .containsExactlyInAnyOrder(tuple(owner.participantId(), null), tuple(alice.participantId(), null)));
        assertThat(onTheBoardOf(owner)).isNull();
        assertThat(offerTo(alice)).hasSize(1);
    }

    @Test
    void theSameOfferAgainTellsNobody_andOneToAnotherGmEndsTheFirst() {
        offerTo(alice);

        assertThat(offerTo(alice)).isEmpty();
        assertThat(offerTo(bob)).hasSize(2);

        refused(() -> members.acceptOffer(member(alice, aliceUser), published::add), HttpStatus.CONFLICT, NO_LONGER);
        members.acceptOffer(member(bob, bobUser), published::add);
        assertThat(ownerNow()).isEqualTo(bobUser);
    }

    /** They could not create a campaign either; the offer waits until an admin has approved them. */
    @Test
    void whoIsNotApprovedAcceptsOnceTheyAre() {
        setStatus(aliceUser, UserStatus.PENDING);

        assertThat(offerTo(alice).getFirst().privately())
                .extracting(BoardEvent.Private::participantId, to -> to.event().offer().needsApproval())
                .as("the owner is not told of their account")
                .containsExactlyInAnyOrder(tuple(owner.participantId(), false), tuple(alice.participantId(), true));
        assertThat(onTheBoardOf(alice).needsApproval()).isTrue();
        assertThat(onTheBoardOf(owner).needsApproval()).isFalse();
        refused(() -> members.acceptOffer(member(alice, aliceUser), published::add), HttpStatus.FORBIDDEN,
                "once an admin has approved your account");
        assertThat(ownerNow()).isEqualTo(ownerUser);

        setStatus(aliceUser, UserStatus.APPROVED);
        members.acceptOffer(member(alice, aliceUser), published::add);

        assertThat(ownerNow()).isEqualTo(aliceUser);
    }

    @Test
    void whoIsNotApprovedMaySayNo() {
        setStatus(aliceUser, UserStatus.PENDING);
        offerTo(alice);

        members.declineOffer(member(alice, aliceUser), published::add);

        assertThat(offeredTo()).isNull();
    }

    /** The campaign login to their place is not enough, nor a superadmin's visit there. */
    @Test
    void onlyTheOneItIsOfferedToAnswers_signedInAsThemselves() {
        offerTo(alice);
        ParticipantPrincipal visit = new ParticipantPrincipal(alice.participantId(), alice.sessionId(), Role.GM,
                false, true);

        for (Memberships.Member other : List.of(member(alice, null), member(alice, bobUser),
                memberships.of(List.of(visit), ownerUser, alice.participantId()))) {
            refused(() -> members.acceptOffer(other, published::add), HttpStatus.FORBIDDEN, "signed in as themselves");
            refused(() -> members.declineOffer(other, published::add), HttpStatus.FORBIDDEN,
                    "signed in as themselves");
        }
        refused(() -> members.acceptOffer(member(bob, bobUser), published::add), HttpStatus.CONFLICT, NO_LONGER);
        assertThat(members.loginsOf(List.of(alice), null).getFirst().offered()).isFalse();
        assertThat(onTheBoardOf(visit)).isNull();
        assertThat(offeredTo()).isEqualTo(aliceUser);
        assertThat(ownerNow()).isEqualTo(ownerUser);
    }

    @Test
    void itIsOfferedByItsOwner_toAnotherGmWithAnAccount() {
        ParticipantPrincipal player = principal(members.join(
                new JoinSessionRequest(campaign.joinCode(), "Pat", null), user("pat", UserStatus.APPROVED)).info());
        String toWhom = "another game master who has an account";

        refused(() -> offerTo(player), HttpStatus.BAD_REQUEST, toWhom);
        refused(() -> offerTo(owner), HttpStatus.BAD_REQUEST, toWhom);
        refused(() -> members.offerOwnership(alice, aliceUser, campaign.sessionId(), bob.participantId()),
                HttpStatus.FORBIDDEN, "Only the campaign's owner");
        refused(() -> members.withdrawOffer(owner, ownerUser, campaign.sessionId()), HttpStatus.CONFLICT,
                "offered to nobody");
        offerTo(alice);
        refused(() -> members.withdrawOffer(alice, aliceUser, campaign.sessionId()), HttpStatus.FORBIDDEN,
                "Only the campaign's owner");
        setStatus(bobUser, UserStatus.BLOCKED);
        refused(() -> offerTo(bob), HttpStatus.CONFLICT, "blocked");
        assertThat(offeredTo()).as("the one before stands").isEqualTo(aliceUser);
    }

    @Nested
    class AnOfferEnds {

        /** What ends an offer without an answer. */
        enum End {
            TAKEN_BACK, MADE_A_PLAYER, REMOVED, LEFT, GIVEN_BY_AN_ADMIN
        }

        @ParameterizedTest
        @EnumSource(End.class)
        void whenTheOwnerOrAnAdminChangesIt_orTheyAreNoGmAnyMore(End end) {
            offerTo(alice);

            List<BoardEvent> events = new ArrayList<>();
            switch (end) {
                case TAKEN_BACK -> events.addAll(members.withdrawOffer(owner, ownerUser, campaign.sessionId()));
                case MADE_A_PLAYER -> events.addAll(members.setRole(owner, ownerUser, campaign.sessionId(),
                        alice.participantId(), Role.PLAYER));
                case REMOVED -> events.addAll(members.removeParticipant(owner, ownerUser, campaign.sessionId(),
                        alice.participantId()));
                case LEFT -> members.leave(member(alice, aliceUser), events::add);
                case GIVEN_BY_AN_ADMIN -> events.addAll(sessions.setOwner(campaign.sessionId(), bobUser).events());
            }

            assertThat(offeredTo()).isNull();
            assertThat(events).filteredOn(e -> e.type() == EventType.OWNER_OFFER).singleElement()
                    .satisfies(event -> assertThat(event.privately())
                            .extracting(BoardEvent.Private::participantId, to -> to.event().offer())
                            .containsExactlyInAnyOrder(tuple(owner.participantId(), null),
                                    tuple(alice.participantId(), null)));
        }

        /** Otherwise it would be theirs to take again when they become a GM once more. */
        @Test
        void forGood_notToComeBackWithTheRole() {
            offerTo(alice);
            members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.PLAYER);
            members.setRole(owner, ownerUser, campaign.sessionId(), alice.participantId(), Role.GM);

            refused(() -> members.acceptOffer(member(alice, aliceUser), published::add), HttpStatus.CONFLICT,
                    NO_LONGER);
        }

        @Test
        void whenTheCampaignGoesToTheTrash_alsoOnceItIsRestored() {
            offerTo(alice);
            deletion.delete(member(owner, ownerUser));
            assertThat(offeredTo()).isNull();

            trash.restore(memberships.inTrash(List.of(owner), ownerUser, owner.participantId()));

            assertThat(offeredAtHome(aliceUser)).isFalse();
        }

        @Test
        void whenItIsAccepted_soTheyDoNotTakeItAgainAfterGivingItBack() {
            offerTo(alice);
            members.acceptOffer(member(alice, aliceUser), published::add);
            members.offerOwnership(alice, aliceUser, campaign.sessionId(), owner.participantId());
            members.acceptOffer(member(owner, ownerUser), published::add);

            refused(() -> members.acceptOffer(member(alice, aliceUser), published::add), HttpStatus.CONFLICT,
                    NO_LONGER);
            assertThat(ownerNow()).isEqualTo(ownerUser);
        }
    }
}
