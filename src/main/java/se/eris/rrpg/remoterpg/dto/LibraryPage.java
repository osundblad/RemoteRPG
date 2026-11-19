package se.eris.rrpg.remoterpg.dto;

import java.util.List;

/** A page of library images, and whether there are more after it. */
public record LibraryPage(List<LibraryImageDto> images, boolean more) {
}
