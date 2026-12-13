package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/**
 * A changed resource: the sheet as the caller sees it, and for a resource everybody sees the Dice log line the change
 * is on ({@code line}) and how much there was before the first change on that line ({@code from}), which taking it back
 * goes back to; both null when nothing was logged.
 */
public record ResourceChangedDto(CharacterSheetDto sheet, UUID line, Integer from) {
}
