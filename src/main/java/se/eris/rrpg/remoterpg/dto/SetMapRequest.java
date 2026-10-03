package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;

import java.util.UUID;

public record SetMapRequest(@NotNull UUID imageId) {
}
