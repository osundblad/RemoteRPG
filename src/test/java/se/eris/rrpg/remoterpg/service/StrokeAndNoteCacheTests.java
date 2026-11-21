package se.eris.rrpg.remoterpg.service;

import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.domain.Stroke;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.dto.StrokeDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;
import se.eris.rrpg.remoterpg.repository.StrokeRepository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The caches of a campaign's drawings and notes: by map in the order made, read once. */
class StrokeAndNoteCacheTests {

    private final StrokeRepository strokes = mock(StrokeRepository.class);
    private final NoteRepository notes = mock(NoteRepository.class);
    private final GameSessionRepository sessions = mock(GameSessionRepository.class);
    private final PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);
    private final StrokeCache strokeCache = new StrokeCache(strokes, sessions, transactions);
    private final NoteCache noteCache = new NoteCache(notes, sessions, transactions);

    private final UUID campaign = UUID.randomUUID();
    private final UUID cellar = UUID.randomUUID();
    private final UUID hall = UUID.randomUUID();

    {
        when(sessions.existsById(campaign)).thenReturn(true);
    }

    private static <T> T madeAt(T made, int second) {
        ReflectionTestUtils.setField(made, "createdAt", Instant.parse("2026-01-01T10:00:00Z").plusSeconds(second));
        return made;
    }

    @Test
    void drawingsAreKeptByMapInTheOrderDrawn_theirPointsReadOnce() {
        Stroke second = madeAt(new Stroke(campaign, cellar, "#000000", 2, "30,40,50,60", false), 2);
        Stroke first = madeAt(new Stroke(campaign, cellar, "#000000", 2, "10,20", true), 1);
        Stroke elsewhere = madeAt(new Stroke(campaign, hall, "#000000", 2, "0,0", false), 0);
        when(strokes.findBySessionId(campaign)).thenReturn(List.of(second, elsewhere, first));

        List<StrokeDto> drawn = strokeCache.onMap(campaign, cellar);
        assertThat(drawn).extracting(StrokeDto::id).containsExactly(first.getId(), second.getId());
        assertThat(drawn.get(1).points()).containsExactly(30, 40, 50, 60);
        // Every reader shares what was read: the same points, not read again.
        assertThat(strokeCache.committedOnMap(campaign, cellar).get(1).points()).isSameAs(drawn.get(1).points());
        assertThat(strokeCache.onMap(campaign, hall)).extracting(StrokeDto::id).containsExactly(elsewhere.getId());
        assertThat(strokeCache.loads()).isOne();
    }

    @Test
    void notesAreKeptByMapInTheOrderMade_withTheGmsText() {
        Note later = madeAt(new Note(UUID.randomUUID(), campaign, cellar, "Altar", 0, 0), 5);
        later.setGmText("Cursed");
        Note earlier = madeAt(new Note(UUID.randomUUID(), campaign, cellar, "Chest", 0, 0), 1);
        when(notes.findBySessionId(campaign)).thenReturn(List.of(later, earlier));

        assertThat(noteCache.onMap(campaign, cellar)).extracting(NoteDto::title, NoteDto::gmText)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Chest", ""),
                        org.assertj.core.groups.Tuple.tuple("Altar", "Cursed"));
        assertThat(noteCache.onMap(campaign, hall)).isEmpty();
        assertThat(noteCache.loads()).isOne();
    }

    @Test
    void aCampaignThereIsNoneOfHasNothing() {
        UUID none = UUID.randomUUID();
        assertThat(strokeCache.onMap(none, cellar)).isEmpty();
        assertThat(noteCache.onMap(none, cellar)).isEmpty();
        assertThat(strokeCache.loads() + noteCache.loads()).isZero();
    }
}
