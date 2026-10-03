package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateSessionRequest(@NotBlank @Size(max = 100) String sessionName,
                                   @NotBlank @Size(max = 50) String displayName) {
}
