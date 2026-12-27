package se.eris.rrpg.remoterpg;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import se.eris.rrpg.remoterpg.domain.ImageType;
import se.eris.rrpg.remoterpg.dto.AddHandoutCommand;
import se.eris.rrpg.remoterpg.dto.BoardEvent;
import se.eris.rrpg.remoterpg.dto.EventType;
import se.eris.rrpg.remoterpg.dto.HandoutDto;
import se.eris.rrpg.remoterpg.dto.OpenHandoutCommand;
import se.eris.rrpg.remoterpg.dto.RemoveHandoutCommand;
import se.eris.rrpg.remoterpg.dto.RestoreCommand;
import se.eris.rrpg.remoterpg.dto.UpdateHandoutCommand;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.service.BoardSnapshots;
import se.eris.rrpg.remoterpg.service.BoardValidation;
import se.eris.rrpg.remoterpg.service.CampaignMembers;
import se.eris.rrpg.remoterpg.service.HandoutCommands;
import se.eris.rrpg.remoterpg.service.ImageService;
import se.eris.rrpg.remoterpg.service.SessionService;
import se.eris.rrpg.remoterpg.service.UndoService;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static se.eris.rrpg.remoterpg.Refusals.refused;
import static se.eris.rrpg.remoterpg.TestCampaign.board;

/**
 * Handouts: the GM's pictures and texts for the players, on no map. Hidden until revealed, and then only for the players
 * they are for (every player, or those chosen), who get them privately without the GM text; opening one reveals it
 * and opens it on their screens. Only the GM makes, changes, opens and deletes them, and a deletion can be undone.
 */
@ApplicationTest
class HandoutsTests {

    @Autowired
    SessionService sessions;
    @Autowired
    CampaignMembers members;
    @Autowired
    BoardSnapshots snapshots;
    @Autowired
    HandoutCommands handouts;
    @Autowired
    UndoService undo;
    @Autowired
    ImageService images;

    TestCampaign campaign;
    UUID sessionId;
    ParticipantPrincipal gm;
    ParticipantPrincipal alice;
    ParticipantPrincipal bob;

    @BeforeEach
    void setUp() {
        campaign = TestCampaign.create(sessions, members, snapshots, "Handouts", "Alice");
        sessionId = campaign.sessionId();
        gm = campaign.gm();
        alice = campaign.player();
        bob = campaign.join(members, "Bob");
    }

    @Nested
    class Making {

        @Test
        void aNewHandoutIsHiddenAndForEveryPlayer_andThePlayersHearNothingOfIt() {
            BoardEvent made = handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), " Letter "));

            assertThat(made.type()).isEqualTo(EventType.HANDOUT_UPDATED);
            assertThat(made.handout()).extracting(HandoutDto::title, HandoutDto::revealed, HandoutDto::toAll,
                    HandoutDto::shownAt).containsExactly("Letter", false, true, null);
            assertThat(made.privately()).isEmpty();
            assertThat(read(gm)).extracting(HandoutDto::title).containsExactly("Letter");
            assertThat(read(alice)).isEmpty();
        }

        @Test
        void aBlankTitleIsHandout() {
            assertThat(add("  ").title()).isEqualTo("Handout");
            assertThat(update(add("Letter"), "", false, true, List.of()).handout().title()).isEqualTo("Handout");
        }

        @Test
        void aHandoutWithTheIdOfAnotherIsRefused() {
            UUID id = add("Letter").id();

            refused(() -> handouts.add(gm, sessionId, new AddHandoutCommand(id, "Map")), HttpStatus.BAD_REQUEST,
                    "Handout already exists");
            refused(() -> handouts.add(gm, sessionId, new AddHandoutCommand(null, "Map")), HttpStatus.BAD_REQUEST,
                    "Handout id is required");
        }

        /**
         * A recap of a session at a time the database cannot hold is refused when it is made, so it never waits to be
         * written; the campaign's handouts go on as before.
         */
        @Test
        void aRecapOfATimeTheDatabaseCannotHoldIsRefused() {
            refused(() -> handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Recap",
                    Instant.parse("+300000-01-01T00:00:00Z"), false)), HttpStatus.BAD_REQUEST, "years 1 to 9999");

            assertThat(add("Letter").title()).isEqualTo("Letter");
        }

        @Test
        void aCampaignHasAtMostItsLimitOfHandouts() {
            for (int i = 0; i < BoardValidation.MAX_HANDOUTS_PER_CAMPAIGN; i++) {
                add("Letter " + i);
            }

            refused(() -> add("One too many"), HttpStatus.BAD_REQUEST, "200 handouts, the most it can have");
        }

        @Test
        void textsAndTitlesAsLongAsANotesAreTheMost() {
            HandoutDto letter = add("Letter");

            refused(() -> update(letter, "x".repeat(101), false, true, List.of()), HttpStatus.BAD_REQUEST,
                    "Handout title must be at most 100 characters");
            refused(() -> handouts.update(gm, sessionId, new UpdateHandoutCommand(letter.id(), "Letter",
                    "x".repeat(10_001), "", null, false, true, List.of())), HttpStatus.BAD_REQUEST,
                    "Handout text is too long");
        }

        @Test
        void aPictureMustBeOneOfTheCampaigns() {
            HandoutDto letter = add("Letter");

            refused(() -> picture(letter, UUID.randomUUID()), HttpStatus.BAD_REQUEST, "Unknown image");
        }
    }

    @Nested
    class Revealing {

        @Test
        void revealedToEveryPlayer_eachGetsItPrivatelyWithoutTheGmText() {
            HandoutDto letter = add("Letter");

            BoardEvent revealed = update(letter, "Letter", true, true, List.of());

            assertThat(revealed.handout().gmText()).isEqualTo("The forger's mark");
            assertThat(revealed.handout().shownAt()).isNotNull();
            assertThat(revealed.privately()).extracting(BoardEvent.Private::participantId)
                    .containsExactly(alice.participantId(), bob.participantId());
            assertThat(revealed.privately()).allSatisfy(p -> {
                assertThat(p.event().type()).isEqualTo(EventType.HANDOUT_UPDATED);
                assertThat(p.event().handout().gmText()).isNull();
                assertThat(p.event().handout().players()).isNull();
                assertThat(p.event().handout().playerText()).isEqualTo("Dear Sir");
            });
            assertThat(read(alice)).extracting(HandoutDto::title, HandoutDto::gmText)
                    .containsExactly(tuple("Letter", null));
        }

        @Test
        void forChosenPlayers_onlyTheyGetIt_andThoseNoLongerChosenLoseIt() {
            HandoutDto letter = add("Letter");

            BoardEvent toAlice = update(letter, "Letter", true, false, List.of(alice.participantId()));
            BoardEvent toBob = update(letter, "Letter", true, false, List.of(bob.participantId()));

            assertThat(toAlice.privately()).extracting(p -> p.participantId(), p -> p.event().type())
                    .containsExactly(tuple(alice.participantId(), EventType.HANDOUT_UPDATED));
            assertThat(toBob.privately()).extracting(p -> p.participantId(), p -> p.event().type())
                    .containsExactlyInAnyOrder(tuple(bob.participantId(), EventType.HANDOUT_UPDATED),
                            tuple(alice.participantId(), EventType.HANDOUT_REMOVED));
            assertThat(read(alice)).isEmpty();
            assertThat(read(bob)).extracting(HandoutDto::title).containsExactly("Letter");
            assertThat(read(gm)).extracting(HandoutDto::players).containsExactly(List.of(bob.participantId()));
        }

        @Test
        void hiddenAgain_thePlayersWhoCouldReadItLoseIt_andItKeepsWhomItIsFor() {
            HandoutDto letter = add("Letter");
            update(letter, "Letter", true, false, List.of(alice.participantId()));

            BoardEvent hidden = update(letter, "Letter", false, false, List.of(alice.participantId()));

            assertThat(hidden.privately()).extracting(p -> p.participantId(), p -> p.event().type())
                    .containsExactly(tuple(alice.participantId(), EventType.HANDOUT_REMOVED));
            assertThat(hidden.handout().players()).containsExactly(alice.participantId());
            assertThat(read(alice)).isEmpty();
        }

        @Test
        void revealingAgainMarksItShownAgain_anEditWhileRevealedDoesNot() {
            HandoutDto letter = add("Letter");
            HandoutDto first = update(letter, "Letter", true, true, List.of()).handout();
            HandoutDto edited = update(letter, "Letter, signed", true, true, List.of()).handout();
            update(letter, "Letter", false, true, List.of());
            HandoutDto again = update(letter, "Letter", true, true, List.of()).handout();

            assertThat(edited.shownAt()).isEqualTo(first.shownAt());
            assertThat(again.shownAt()).isAfterOrEqualTo(first.shownAt());
        }

        @Test
        void onlyTheCampaignsPlayersCanBeChosen() {
            HandoutDto letter = add("Letter");

            refused(() -> update(letter, "Letter", true, false, List.of(gm.participantId())),
                    HttpStatus.BAD_REQUEST, "only be for the campaign's players");
            refused(() -> update(letter, "Letter", true, false, List.of(UUID.randomUUID())),
                    HttpStatus.BAD_REQUEST, "only be for the campaign's players");
        }

        @Test
        void aPlayerChosenTwiceIsChosenOnce() {
            HandoutDto letter = add("Letter");

            BoardEvent chosen = update(letter, "Letter", true, false,
                    List.of(alice.participantId(), alice.participantId()));

            assertThat(chosen.handout().players()).containsExactly(alice.participantId());
        }

        @Test
        void theGmAsThePlayersSeesWhatIsRevealedToEveryPlayer() {
            update(add("Letter"), "Letter", true, true, List.of());
            update(add("Note to Alice"), "Note to Alice", true, false, List.of(alice.participantId()));
            add("Draft");

            assertThat(board(snapshots, gm, sessionId, true).handouts())
                    .extracting(HandoutDto::title, HandoutDto::gmText).containsExactly(tuple("Letter", null));
        }

        @Test
        void aPlayerWhoLeavesTheCampaignLeavesTheListsOfThoseTheyWereChosenFor() {
            HandoutDto letter = add("Letter");
            update(letter, "Letter", true, false, List.of(alice.participantId(), bob.participantId()));

            members.removeParticipant(gm, null, sessionId, bob.participantId());

            assertThat(read(gm)).extracting(HandoutDto::players).containsExactly(List.of(alice.participantId()));
        }
    }

    @Nested
    class Opening {

        @Test
        void openingAHiddenHandoutRevealsIt_andOpensItForThePlayersItIsFor() {
            HandoutDto letter = add("Letter");
            update(letter, "Letter", false, false, List.of(bob.participantId()));

            BoardEvent opened = handouts.open(gm, sessionId, new OpenHandoutCommand(letter.id()));

            assertThat(opened.type()).isEqualTo(EventType.HANDOUT_OPENED);
            assertThat(opened.handout().revealed()).isTrue();
            assertThat(opened.handout().shownAt()).isNotNull();
            assertThat(opened.privately()).extracting(p -> p.participantId(), p -> p.event().type())
                    .containsExactly(tuple(bob.participantId(), EventType.HANDOUT_OPENED));
            assertThat(opened.privately().getFirst().event().handout().gmText()).isNull();
            assertThat(read(bob)).extracting(HandoutDto::title).containsExactly("Letter");
        }

        @Test
        void openingAgainMarksItShownAgain() {
            HandoutDto letter = add("Letter");
            HandoutDto first = handouts.open(gm, sessionId, new OpenHandoutCommand(letter.id())).handout();

            HandoutDto again = handouts.open(gm, sessionId, new OpenHandoutCommand(letter.id())).handout();

            assertThat(again.shownAt()).isAfterOrEqualTo(first.shownAt());
        }
    }

    @Nested
    class Deleting {

        @Test
        void theReadersLoseIt_andTheGmPutsItBackAsItWasForThoseStillChosen() {
            HandoutDto letter = add("Letter");
            update(letter, "Letter", true, false, List.of(alice.participantId(), bob.participantId()));
            UUID undoId = UUID.randomUUID();

            BoardEvent removed = handouts.remove(gm, sessionId, new RemoveHandoutCommand(letter.id(), undoId));
            members.removeParticipant(gm, null, sessionId, bob.participantId());
            List<BoardEvent> back = undo.restore(gm, sessionId, new RestoreCommand(undoId));

            assertThat(removed.type()).isEqualTo(EventType.HANDOUT_REMOVED);
            assertThat(removed.privately()).extracting(p -> p.participantId(), p -> p.event().type())
                    .containsExactlyInAnyOrder(tuple(alice.participantId(), EventType.HANDOUT_REMOVED),
                            tuple(bob.participantId(), EventType.HANDOUT_REMOVED));
            assertThat(back).singleElement().satisfies(event -> {
                assertThat(event.handout()).extracting(HandoutDto::id, HandoutDto::gmText, HandoutDto::players)
                        .containsExactly(letter.id(), "The forger's mark", List.of(alice.participantId()));
                assertThat(event.privately()).extracting(BoardEvent.Private::participantId)
                        .containsExactly(alice.participantId());
            });
            assertThat(read(alice)).extracting(HandoutDto::id).containsExactly(letter.id());
        }

        @Test
        void aHandoutAlreadyBackIsNotPutBackTwice() {
            HandoutDto letter = add("Letter");
            UUID undoId = UUID.randomUUID();
            handouts.remove(gm, sessionId, new RemoveHandoutCommand(letter.id(), undoId));
            undo.restore(gm, sessionId, new RestoreCommand(undoId));

            refused(() -> undo.restore(gm, sessionId, new RestoreCommand(undoId)), HttpStatus.NOT_FOUND,
                    "Too late to bring that back");
        }

        @Test
        void aHandoutThatIsNoneIsNotFound() {
            refused(() -> handouts.remove(gm, sessionId, new RemoveHandoutCommand(UUID.randomUUID(), null)),
                    HttpStatus.NOT_FOUND, "Handout not found");
            refused(() -> handouts.open(gm, sessionId, new OpenHandoutCommand(null)), HttpStatus.BAD_REQUEST,
                    "Handout id is required");
        }
    }

    @Nested
    class Pictures {

        @Test
        void aHandoutsPictureCountsAsUsed_andCannotBeDeletedWhileItIs() {
            UUID portrait = TestImages.store(images, sessionId, gm.participantId(), "Portrait", ImageType.HANDOUT);
            HandoutDto letter = add("Letter");
            picture(letter, portrait);

            refused(() -> images.delete(sessionId, portrait), HttpStatus.CONFLICT,
                    "Used by 1 handout: change or delete it first");
        }
    }

    @Test
    void onlyTheGmMakesChangesOpensAndDeletesHandouts() {
        HandoutDto letter = add("Letter");

        refused(() -> handouts.add(alice, sessionId, new AddHandoutCommand(UUID.randomUUID(), "Mine")),
                HttpStatus.FORBIDDEN, "game master");
        refused(() -> handouts.update(alice, sessionId, new UpdateHandoutCommand(letter.id(), "Mine", "", "", null,
                true, true, List.of())), HttpStatus.FORBIDDEN, "game master");
        refused(() -> handouts.open(alice, sessionId, new OpenHandoutCommand(letter.id())), HttpStatus.FORBIDDEN, "game master");
        refused(() -> handouts.remove(alice, sessionId, new RemoveHandoutCommand(letter.id(), null)),
                HttpStatus.FORBIDDEN, "game master");
    }

    private HandoutDto add(String title) {
        return handouts.add(gm, sessionId, new AddHandoutCommand(UUID.randomUUID(), title)).handout();
    }

    /** Sets the handout's title, whether it is revealed and whom it is for, with the same texts each time. */
    private BoardEvent update(HandoutDto handout, String title, boolean revealed, boolean toAll, List<UUID> players) {
        return handouts.update(gm, sessionId, new UpdateHandoutCommand(handout.id(), title, "Dear Sir",
                "The forger's mark", null, revealed, toAll, players));
    }

    private BoardEvent picture(HandoutDto handout, UUID imageId) {
        return handouts.update(gm, sessionId, new UpdateHandoutCommand(handout.id(), handout.title(), "", "", imageId,
                false, true, List.of()));
    }

    /** The handouts the participant gets with the board. */
    private List<HandoutDto> read(ParticipantPrincipal participant) {
        return board(snapshots, participant, sessionId).handouts();
    }
}
