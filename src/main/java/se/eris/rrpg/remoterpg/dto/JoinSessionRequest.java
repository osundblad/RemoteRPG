package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record JoinSessionRequest(@NotBlank @Size(max = 16) String joinCode,
                                 @NotBlank @Size(max = 50) String displayName) {
}
