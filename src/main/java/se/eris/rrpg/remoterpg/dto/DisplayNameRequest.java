package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** A user's new display name; trimmed and checked by the server (see AccessControl.md). */
public record DisplayNameRequest(@NotNull @Size(max = 100) String displayName) {
}
