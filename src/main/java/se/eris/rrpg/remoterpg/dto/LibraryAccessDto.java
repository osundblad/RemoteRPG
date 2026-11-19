package se.eris.rrpg.remoterpg.dto;

/** What the caller may do with the image library: browse it always, and change it if {@code canEdit}. */
public record LibraryAccessDto(boolean canEdit) {
}
