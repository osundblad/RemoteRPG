package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** So much heavy work is under way at once, and of each user half of it; more waits, and is refused after a while. */
class HeavyWorkTests {

    private static final GeneratorUser ANNA = user();
    private static final GeneratorUser BO = user();
    private static final GeneratorUser CIA = user();

    private final PlayState state = mock(PlayState.class);
    private final AtomicBoolean hasTurn = new AtomicBoolean();
    private final AtomicInteger checked = new AtomicInteger();
    private final AtomicBoolean signedOut = new AtomicBoolean();
    private final HeavyWork impatient = heavy(Duration.ofMillis(100));
    private final HeavyWork patient = heavy(Duration.ofSeconds(30));
    private final CountDownLatch leave = new CountDownLatch(1);
    private final List<CompletableFuture<String>> under = new ArrayList<>();

    /** Four at once, two of each user. */
    private HeavyWork heavy(Duration wait) {
        return heavy(4, new Processors(4, 2), wait);
    }

    private HeavyWork heavy(int inAll, Processors processors, Duration wait) {
        return new HeavyWork(inAll, 2, processors, wait, asking -> HeavyWork.keyOf(asking, true, state),
                hasTurn::get, () -> {
            checked.incrementAndGet();
            if (signedOut.get()) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Not logged in");
            }
        });
    }

    @AfterEach
    void letTheHeldWorkEnd() {
        leave.countDown();
        under.forEach(CompletableFuture::join);
    }

    private static GeneratorUser user() {
        return new GeneratorUser(member(), GeneratorOwner.ofUser(UUID.randomUUID()));
    }

    private static ParticipantPrincipal member() {
        return new ParticipantPrincipal(UUID.randomUUID(), UUID.randomUUID(), Role.GM);
    }

    /** Has the user do {@code times} pieces of work that end when the test does, and waits until all have begun. */
    private void busy(HeavyWork heavy, GeneratorUser user, int times) {
        CountDownLatch begun = new CountDownLatch(times);
        for (int i = 0; i < times; i++) {
            under.add(start(heavy, user, () -> {
                begun.countDown();
                leave.await();
                return "held";
            }));
        }
        await().until(() -> begun.getCount() == 0);
    }

    private static CompletableFuture<String> start(HeavyWork heavy, GeneratorUser user,
                                                   HeavyWork.Work<String, Exception> work) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return heavy.of(user, work);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }, Executors.newVirtualThreadPerTaskExecutor());
    }

    private static void refused(HeavyWork heavy, GeneratorUser user) {
        AtomicBoolean done = new AtomicBoolean();
        assertThatThrownBy(() -> heavy.of(user, () -> {
            done.set(true);
            return "done";
        })).isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        assertThat(done).as("done all the same").isFalse();
    }

    @Test
    void aUserPastTheirShareIsRefused_andTheOthersAreNot() {
        busy(impatient, ANNA, 2);

        refused(impatient, ANNA);
        assertThat(impatient.<String, RuntimeException>of(BO, () -> "done")).isEqualTo("done");
    }

    /**
     * Rolls and sheets share the processors: one user's are no more than their share together, and the rolls of all
     * leave a place for a sheet.
     */
    @Test
    void rollsAndSheetsShareTheProcessors() {
        Processors processors = new Processors(4, 2);
        HeavyWork rolls = heavy(3, processors, Duration.ofMillis(100));
        busy(rolls, ANNA, 2);
        busy(rolls, BO, 1);

        refused(rolls, CIA);
        assertThat(processors.takeWithin(ANNA.owner(), Duration.ofMillis(20))).as("hers are rolling").isNull();
        Processors.Held sheet = processors.takeWithin(CIA.owner(), Duration.ZERO);
        assertThat(sheet).isNotNull();
        processors.giveBack(sheet);

        Processors one = new Processors(1, 1);
        HeavyWork roll = heavy(1, one, Duration.ofMillis(100));
        sheet = one.takeWithin(ANNA.owner(), Duration.ZERO);
        try {
            assertThat(CompletableFuture.supplyAsync(() -> {
                refused(roll, BO);
                return "refused";
            }).join()).isEqualTo("refused");
        } finally {
            one.giveBack(sheet);
        }
        assertThat(roll.<String, RuntimeException>of(BO, () -> {
            Processors.Held within = one.takeWithin(BO.owner(), Duration.ZERO);
            assertThat(within).as("it has one already").isNotNull();
            one.giveBack(within);
            assertThat(CompletableFuture.supplyAsync(() -> one.takeWithin(CIA.owner(), Duration.ZERO)).join())
                    .as("still taken").isNull();
            return "done";
        })).isEqualTo("done");
        assertThat(one.takeWithin(CIA.owner(), Duration.ZERO)).as("given back").isNotNull();
    }

    /** The same user in another campaign, as from another browser. */
    @Test
    void aUserIsOneWhereverTheyAreLoggedIn() {
        busy(impatient, ANNA, 2);

        refused(impatient, new GeneratorUser(member(), ANNA.owner()));
    }

    @Test
    void pastWhatIsDoneInAllEverybodyIsRefused() {
        busy(impatient, ANNA, 2);
        busy(impatient, BO, 2);

        refused(impatient, CIA);
    }

    @Test
    void whoWaitsIsDoneOnceAPlaceIsFree() {
        busy(patient, ANNA, 2);
        CompletableFuture<String> third = start(patient, ANNA, () -> "done");
        await().until(() -> patient.waiting() == 1);
        assertThat(third).isNotDone();

        leave.countDown();

        assertThat(third.join()).isEqualTo("done");
    }

    /** Else a user with many requests would have the whole line for everybody's places. */
    @Test
    void whatWaitsForTheUsersOwnPlaceIsNotInTheLineForEverybodys() {
        busy(patient, ANNA, 2);
        for (int i = 2; i < HeavyWork.MOST_OF_EACH; i++) {
            under.add(start(patient, ANNA, () -> "later"));
        }
        await().until(() -> patient.waiting() == HeavyWork.MOST_OF_EACH - 2);

        assertThat(patient.<String, RuntimeException>of(BO, () -> "done")).isEqualTo("done");
    }

    /** What waits keeps what it was sent in memory. */
    @Test
    void aUserHasOnlySoManyWaiting_andTheOthersCanWait() {
        busy(patient, ANNA, 2);
        for (int i = 2; i < HeavyWork.MOST_OF_EACH; i++) {
            under.add(start(patient, ANNA, () -> "later"));
        }
        await().until(() -> patient.waiting() == HeavyWork.MOST_OF_EACH - 2);

        refused(patient, ANNA);
        assertThat(patient.waiting()).as("at once").isEqualTo(HeavyWork.MOST_OF_EACH - 2);
        assertThat(patient.<String, RuntimeException>of(BO, () -> "done")).isEqualTo("done");
    }

    /** Where nobody signs in everybody is the one owner, and yet not one person. */
    @Test
    void withoutTheSignInGateEachMemberCountsForThemselves() {
        ParticipantPrincipal member = member();

        assertThat(HeavyWork.keyOf(new GeneratorUser(member, GeneratorOwner.LOCAL), false, state))
                .isEqualTo("member:" + member.participantId());
    }

    /** Or somebody would have a share for each guest they made a game master. */
    @Test
    void aGameMasterWithoutProjectsCountsForTheOwnerOfTheCampaign() {
        UUID owner = UUID.randomUUID();
        ParticipantPrincipal guest = member();
        when(state.ownerIfInMemory(eq(guest.sessionId()), any())).thenReturn(owner);

        assertThat(HeavyWork.keyOf(new GeneratorUser(guest, null), true, state))
                .isEqualTo(GeneratorOwner.ofUser(owner));
        ParticipantPrincipal notInMemory = member();
        ParticipantPrincipal ownerless = member();
        when(state.ownerIfInMemory(eq(ownerless.sessionId()), any())).thenAnswer(asked -> asked.getArgument(1));
        for (ParticipantPrincipal other : List.of(notInMemory, ownerless)) {
            assertThat(HeavyWork.keyOf(new GeneratorUser(other, null), true, state))
                    .isEqualTo("campaign:" + other.sessionId());
        }
    }

    /** The campaign's players wait for the turn, and so would for the place. */
    @Test
    void whoHasACampaignsTurnIsRefusedRatherThanWait() {
        busy(patient, ANNA, 2);
        hasTurn.set(true);

        refused(patient, ANNA);
        assertThat(patient.<String, RuntimeException>of(BO, () -> "done")).as("without a wait").isEqualTo("done");
    }

    @Test
    void whoSignedOutWhileWaitingIsRefused_andTheirPlaceIsFreeAgain() {
        busy(patient, ANNA, 2);
        CompletableFuture<String> third = start(patient, ANNA, () -> "done");
        await().until(() -> patient.waiting() == 1);
        assertThat(checked).as("those that did not wait are not checked").hasValue(0);
        signedOut.set(true);

        leave.countDown();

        assertThatThrownBy(third::join).rootCause().hasMessageContaining("Not logged in");
        assertThat(patient.<String, RuntimeException>of(ANNA, () -> "done")).isEqualTo("done");
        await().until(() -> patient.users() == 0);
    }

    @Test
    void workThatFailsGivesItsPlacesBack_andNobodyIsRemembered() {
        for (int i = 0; i < 5; i++) {
            assertThatThrownBy(() -> impatient.of(ANNA, () -> {
                throw new IOException("broken");
            })).isInstanceOf(IOException.class).hasMessage("broken");
        }

        assertThat(impatient.<String, RuntimeException>of(ANNA, () -> "done")).isEqualTo("done");
        assertThat(impatient.users()).isZero();
    }

    @Test
    void whoIsInterruptedWhileWaitingIsRefused() {
        busy(patient, ANNA, 2);
        Thread.currentThread().interrupt();

        refused(patient, ANNA);

        assertThat(Thread.interrupted()).as("still interrupted").isTrue();
    }
}
