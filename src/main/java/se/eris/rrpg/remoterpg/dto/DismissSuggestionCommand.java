package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.util.UUID;

/** Takes a suggested route away: a player their own (null), the GM the one of that participant. */
public record DismissSuggestionCommand(@Nullable UUID participantId) {
}
