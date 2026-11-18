package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** The email of the user to own a campaign. */
public record SetOwnerRequest(@NotBlank @Size(max = 320) String email) {
}
