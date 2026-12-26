package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** A label of the image library, with how many pictures carry it, the library's own and samples. */
public record LibraryLabelDto(UUID id, String name, long count) {
}
