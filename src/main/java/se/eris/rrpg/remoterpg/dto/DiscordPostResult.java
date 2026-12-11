package se.eris.rrpg.remoterpg.dto;

/**
 * GM: how a message the GM posted went (a test message, the session's start), with the channel as it is after it.
 *
 * @param posted   whether Discord took it
 * @param why      why not, for the GM; null when it was posted
 * @param settings the channel now
 */
public record DiscordPostResult(boolean posted, String why, DiscordSettingsDto settings) {
}
