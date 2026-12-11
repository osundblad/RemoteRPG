package se.eris.rrpg.remoterpg.service;

import java.util.UUID;

/**
 * A campaign's Discord channel changed in a way its GMs should hear of at once: connected, disconnected, or stopped
 * taking messages. Their clients ask for it again ({@code dto.DiscordSettingsDto}).
 */
public record DiscordChanged(UUID sessionId) {
}
