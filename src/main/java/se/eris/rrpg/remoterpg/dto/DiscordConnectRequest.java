package se.eris.rrpg.remoterpg.dto;

/** GM: a channel webhook's link, as Discord's Copy Webhook URL gives it, to connect the campaign to. */
public record DiscordConnectRequest(String link) {
}
