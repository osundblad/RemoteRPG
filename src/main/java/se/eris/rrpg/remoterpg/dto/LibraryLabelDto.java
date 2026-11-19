package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** A label of the image library, with how many images carry it. */
public record LibraryLabelDto(UUID id, String name, long count) {
}
