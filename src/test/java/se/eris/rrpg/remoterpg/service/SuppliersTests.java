package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;

class SuppliersTests {

    @Test
    void aMemoizedSupplierAsksOnlyWhenFirstAskedAndKeepsWhatItGot() {
        AtomicInteger asked = new AtomicInteger();
        Supplier<String> memoized = Suppliers.memoized(() -> "value " + asked.incrementAndGet());

        assertThat(asked).hasValue(0);
        assertThat(memoized.get()).isEqualTo("value 1");
        assertThat(memoized.get()).isEqualTo("value 1");
        assertThat(asked).hasValue(1);
    }

    @Test
    void aNullIsNotKept_soItIsAskedForAgain() {
        AtomicInteger asked = new AtomicInteger();
        Supplier<String> memoized = Suppliers.memoized(() -> asked.incrementAndGet() < 3 ? null : "late");

        assertThat(memoized.get()).isNull();
        assertThat(memoized.get()).isNull();
        assertThat(memoized.get()).isEqualTo("late");
        assertThat(memoized.get()).isEqualTo("late");
        assertThat(asked).hasValue(3);
    }
}
