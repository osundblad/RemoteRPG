package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.store.Kinds;
import se.eris.rrpg.remoterpg.store.PlayState;

import java.util.Comparator;

/**
 * A campaign's notes, by map in the order they were made, with the GM's text: for the board's snapshot, which gives
 * players the revealed ones {@link NoteDto#redacted() redacted}.
 */
@Service
public class NoteCache extends MapItemsCache<Note, NoteDto> {

    public NoteCache(PlayState state) {
        super(state, Kinds.NOTE, Comparator.comparing(Note::getCreatedAt).thenComparing(Note::getId), NoteDto::from);
    }
}
