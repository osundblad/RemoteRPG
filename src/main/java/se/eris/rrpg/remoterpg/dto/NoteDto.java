package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.NonNull;
import se.eris.rrpg.remoterpg.domain.Note;

import java.util.UUID;

public record NoteDto(UUID id, String title, String playerText, String gmText, double x, double y, boolean revealed) {

    public static @NonNull NoteDto from(Note n) {
        return new NoteDto(n.getId(), n.getTitle(), n.getPlayerText(), n.getGmText(), n.getX(), n.getY(),
                n.isRevealed());
    }

    /** The same note at another place. */
    public @NonNull NoteDto placed(double x, double y) {
        return new NoteDto(id, title, playerText, gmText, x, y, revealed);
    }

    /** The same note without its GM section, for players (the GM section is never revealed). */
    public @NonNull NoteDto redacted() {
        return new NoteDto(id, title, playerText, null, x, y, revealed);
    }
}
