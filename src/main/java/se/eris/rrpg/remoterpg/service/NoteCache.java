package se.eris.rrpg.remoterpg.service;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import se.eris.rrpg.remoterpg.domain.Note;
import se.eris.rrpg.remoterpg.dto.NoteDto;
import se.eris.rrpg.remoterpg.repository.GameSessionRepository;
import se.eris.rrpg.remoterpg.repository.NoteRepository;

import java.util.Comparator;

/**
 * A campaign's notes as last saved, by map in the order they were made, with the GM's text: for the board's snapshot,
 * which gives players the revealed ones {@link NoteDto#redacted() redacted}.
 */
@Service
public class NoteCache extends MapItemsCache<Note, NoteDto> {

    public NoteCache(NoteRepository notes, GameSessionRepository sessions, PlatformTransactionManager transactions) {
        super(sessions, transactions, notes::findBySessionId,
                Comparator.comparing(Note::getCreatedAt).thenComparing(Note::getId), Note::getMapId, NoteDto::from);
    }
}
