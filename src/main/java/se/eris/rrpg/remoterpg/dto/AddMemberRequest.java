package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** A GM adds a user who has signed in, by their email, as a player. */
public record AddMemberRequest(@NotBlank @Size(max = 320) String email) {
}
