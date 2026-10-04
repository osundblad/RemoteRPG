package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** GM only: sets a note's title, its player and GM markdown sections, and whether the players can see it. */
public record UpdateNoteCommand(UUID noteId, String title, String playerText, String gmText, boolean revealed) {
}
