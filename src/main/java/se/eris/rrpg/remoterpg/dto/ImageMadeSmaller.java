package se.eris.rrpg.remoterpg.dto;

import java.util.UUID;

/** The smaller picture that took another's place ({@code imageId}), and the original, kept under a name that says so. */
public record ImageMadeSmaller(UUID imageId, UUID originalId) {
}
