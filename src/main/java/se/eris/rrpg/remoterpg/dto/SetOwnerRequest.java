package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;

import java.util.UUID;

/** The user to own a campaign. */
public record SetOwnerRequest(@NotNull UUID userId) {
}
