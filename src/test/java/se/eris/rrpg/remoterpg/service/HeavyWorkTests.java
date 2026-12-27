package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.eris.rrpg.remoterpg.domain.Role;
import se.eris.rrpg.remoterpg.security.GeneratorOwner;
import se.eris.rrpg.remoterpg.security.GeneratorUser;
import se.eris.rrpg.remoterpg.security.ParticipantPrincipal;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static se.eris.rrpg.remoterpg.QuickWaits.await;

/** So much heavy work is under way at once, and of each user half of it; more waits, and is refused after a while. */
class HeavyWorkTests {

    private static final GeneratorUser ANNA = user();
    private static final GeneratorUser BO = user();
    private static final GeneratorUser CIA = user();

    /** Four at once, two of each user. */
    private final HeavyWork impatient = new HeavyWork(4, 2, Duration.ofMillis(100));
    private final HeavyWork patient = new HeavyWork(4, 2, Duration.ofSeconds(30));
    private final CountDownLatch leave = new CountDownLatch(1);
    private final List<CompletableFuture<String>> under = new ArrayList<>();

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
        for (int i = 0; i < 10; i++) {
            under.add(start(patient, ANNA, () -> "later"));
        }
        await().until(() -> patient.waiting() == 10);

        assertThat(patient.<String, RuntimeException>of(BO, () -> "done")).isEqualTo("done");
    }

    /** Where nobody signs in everybody is the one owner, and yet not one person. */
    @Test
    void withoutTheSignInGateEachMemberCountsForThemselves() {
        GeneratorUser local = new GeneratorUser(member(), GeneratorOwner.LOCAL);
        busy(impatient, local, 2);

        refused(impatient, local);
        assertThat(impatient.<String, RuntimeException>of(new GeneratorUser(member(), GeneratorOwner.LOCAL),
                () -> "done")).isEqualTo("done");
        assertThat(impatient.<String, RuntimeException>of(new GeneratorUser(member(), null), () -> "done"))
                .isEqualTo("done");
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
