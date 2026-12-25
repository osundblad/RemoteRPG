package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import se.eris.rrpg.remoterpg.domain.GeneratorForm;
import se.eris.rrpg.remoterpg.generator.TableJson;
import se.eris.rrpg.remoterpg.repository.GeneratorTableRepository;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The forms kept read: which are, and for how long. */
class ParsedTablesTests {

    private final TableProjectChanges changes = new TableProjectChanges();
    private final ParsedTables parsed = new ParsedTables(mock(GeneratorTableRepository.class),
            _ -> mock(TableJson.class), changes);
    private final UUID project = UUID.randomUUID();
    private final AtomicInteger reads = new AtomicInteger();

    /** How many times the form was read from the database, once it has been asked for now. */
    private int readsOf(String name, int length) {
        return readsOf(project, name, length);
    }

    private int readsOf(UUID projectId, String name, int length) {
        reads.set(0);
        parsed.form(projectId, name, () -> {
            reads.incrementAndGet();
            GeneratorForm form = mock(GeneratorForm.class);
            when(form.getContent()).thenReturn("x".repeat(length));
            return form;
        });
        return reads.get();
    }

    @Test
    void aFormIsReadOnceUntilItsProjectChanges() {
        assertThat(readsOf("rat.txt", 10)).isEqualTo(1);
        assertThat(readsOf("rat.txt", 10)).isZero();

        changes.changed(project);

        assertThat(readsOf("rat.txt", 10)).isEqualTo(1);
    }

    @Test
    void theFormsFilledInLastAreKept_byTheirNumber() {
        for (int i = 0; i < ParsedTables.KEPT_FORMS; i++) {
            readsOf("form " + i, 10);
        }
        assertThat(readsOf("form 0", 10)).isZero();

        readsOf("one more", 10);

        assertThat(readsOf("form 0", 10)).as("used lately").isZero();
        assertThat(readsOf("form 1", 10)).as("used longest ago").isEqualTo(1);
    }

    @Test
    void theFormsFilledInLastAreKept_byTheirLength() {
        int length = (int) ParsedTables.MAX_FORM_CHARS / 10;
        for (int i = 0; i < 10; i++) {
            readsOf("form " + i, length);
        }
        assertThat(readsOf("form 0", length)).isZero();

        assertThat(readsOf("one more", length)).isEqualTo(1);

        assertThat(readsOf("one more", length)).isZero();
        assertThat(readsOf("form 0", length)).isZero();
        assertThat(readsOf("too long", 11 * length)).isEqualTo(1);
        assertThat(readsOf("too long", 11 * length)).as("longer than all may be together").isEqualTo(1);
        assertThat(readsOf("rat.txt", 10)).isEqualTo(1);
        assertThat(readsOf("rat.txt", 10)).isZero();
    }

    @Test
    void aFormReadAgainCountsOnce() {
        UUID another = UUID.randomUUID();
        readsOf(another, "rat.txt", 10);
        for (int i = 0; i < 5; i++) {
            changes.changed(project);
            assertThat(readsOf("long", (int) ParsedTables.MAX_FORM_CHARS / 2)).isEqualTo(1);
        }

        assertThat(readsOf(another, "rat.txt", 10)).isZero();
    }
}
