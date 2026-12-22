package se.eris.rrpg.remoterpg.dto;

/**
 * What the caller may do with the image library: browse it always, change it if {@code canEdit}, and download several
 * pictures at once as one archive if {@code canDownloadSeveral} (an approved user; anyone without the sign-in gate).
 */
public record LibraryAccessDto(boolean canEdit, boolean canDownloadSeveral) {
}
