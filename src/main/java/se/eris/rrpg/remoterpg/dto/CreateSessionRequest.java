package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** A new campaign: its name, and the GM's name when they are a guest (a signed-in user's display name is used). */
public record CreateSessionRequest(@NotBlank @Size(max = 100) String sessionName,
                                   @Size(max = 100) String displayName) {
}
