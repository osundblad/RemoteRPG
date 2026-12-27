package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.DerivedValue;
import se.eris.rrpg.remoterpg.dto.CharacterSheetDto;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

/** Derived values kept by what they are made of, and worked out a few at a time. */
class KeptDerivedValuesTests {

    private static final Duration LONG = Duration.ofSeconds(30);
    private static final Runnable NOT_TOLD = () -> {
    };

    private final KeptDerivedValues kept = new KeptDerivedValues(10_000, 2, 1);
    private final AtomicInteger worked = new AtomicInteger();

    private static KeptDerivedValues.Key key(String who) {
        return new KeptDerivedValues.Key(List.of(new DerivedValue("Bonus", "stats", "$[bonus]")), Map.of("who", who),
                List.of(new UUID(0, 1)), List.of(0L));
    }

    private KeptDerivedValues.Worked work(String value, boolean settled) {
        worked.incrementAndGet();
        return new KeptDerivedValues.Worked(List.of(new CharacterSheetDto.Value("Bonus", "stats", value, null)),
                settled);
    }

    private String asked(String who, String asker) {
        return kept.of(key(who), asker, LONG, NOT_TOLD, () -> work(who, true)).getFirst().value();
    }

    /** Ten who ask for the same at once, for one owner, have it worked out once, and nobody is turned away. */
    @Test
    void aGroupThatAsksAtOnceHasItWorkedOutOnce() throws Exception {
        CountDownLatch goOn = new CountDownLatch(1);
        List<Future<List<CharacterSheetDto.Value>>> all = new ArrayList<>();
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            try {
                for (int i = 0; i < 10; i++) {
                    all.add(executor.submit(() -> kept.of(key("hero"), "anna", LONG, NOT_TOLD, () -> {
                        awaited(goOn);
                        return work("+T4", true);
                    })));
                }
                await().until(() -> kept.waiting() == 9);
            } finally {
                goOn.countDown();
            }
            for (Future<List<CharacterSheetDto.Value>> one : all) {
                assertThat(one.get()).extracting(CharacterSheetDto.Value::value).containsExactly("+T4");
            }
        }
        assertThat(worked).hasValue(1);
    }

    /** One owner's sheets leave places for another's; their own next has to wait, and is told it did. */
    @Test
    void oneOwnersSheetsLeaveAPlaceForAnothers() throws Exception {
        CountDownLatch goOn = new CountDownLatch(1);
        CountDownLatch begun = new CountDownLatch(1);
        AtomicInteger waited = new AtomicInteger();
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            try {
                executor.submit(() -> kept.of(key("slow"), "anna", LONG, NOT_TOLD, () -> {
                    begun.countDown();
                    awaited(goOn);
                    return work("slow", true);
                }));
                begun.await();

                assertThat(asked("other", "bo")).isEqualTo("other");
                assertThat(kept.of(key("next"), "anna", Duration.ofMillis(20), waited::incrementAndGet,
                        () -> work("next", true))).isNull();
                assertThat(waited).hasValue(1);
                assertThat(kept.of(key("other"), "anna", Duration.ZERO, waited::incrementAndGet,
                        () -> work("again", true))).as("kept, so no place is needed").isNotNull();
                assertThat(waited).hasValue(1);
            } finally {
                goOn.countDown();
            }
        }
    }

    @Test
    void whatIsNotSettledIsNotKept_andAFailureGivesThePlaceBack() {
        kept.of(key("late"), "anna", LONG, NOT_TOLD, () -> work("late", false));
        assertThat(kept.size()).isZero();
        assertThatThrownBy(() -> kept.of(key("late"), "anna", LONG, NOT_TOLD, () -> {
            throw new IllegalStateException("broken");
        })).hasMessage("broken");

        assertThat(asked("late", "anna")).isEqualTo("late");
        assertThat(asked("late", "anna")).isEqualTo("late");
        assertThat(worked).hasValue(2);
    }

    /** What is kept has a bound on its characters; what was asked for longest ago goes first. */
    @Test
    void whatWasAskedForLongestAgoIsForgottenWhenItGetsTooMuch() {
        String text = "x".repeat(2_000);
        asked("a" + text, "anna");
        asked("b" + text, "anna");
        asked("a" + text, "anna");
        assertThat(worked).hasValue(2);
        asked("c" + text, "anna");

        assertThat(kept.size()).isEqualTo(2);
        asked("a" + text, "anna");
        assertThat(worked).as("asked for lately, so kept").hasValue(3);
        asked("b" + text, "anna");
        assertThat(worked).hasValue(4);

        asked("y".repeat(20_000), "anna");
        assertThat(kept.size()).as("larger than all that may be kept").isZero();
    }

    private static void awaited(CountDownLatch latch) {
        try {
            latch.await();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }
}
