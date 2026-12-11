package se.eris.rrpg.remoterpg.dto;

import se.eris.rrpg.remoterpg.domain.DiscordOptions;

import java.time.Instant;
import java.util.List;

/**
 * GM: the campaign's Discord channel as its GM sees it on the Campaign page. Never the webhook's link, which stays on
 * the server.
 *
 * @param available    whether this server posts to Discord at all; when not, the rest says nothing
 * @param connected    whether a channel is connected
 * @param webhookName  the webhook's name in Discord, which tells the GM which one it is; null when none is connected
 * @param inThread     whether it posts in a thread of its channel
 * @param connectedAt  when it was connected
 * @param lastPostedAt when a message was last posted; null when none has been yet
 * @param lastFailedAt when a message last failed; null when none has
 * @param lastFailure  why that message failed, for the GM
 * @param stoppedAt    when Discord said the webhook is gone (deleted in Discord), after which nothing is posted until
 *                     one is connected again; null while it takes messages
 * @param options      what is posted
 * @param mentioned    the players who sign in with Discord, whom messages mention (a ping in Discord)
 * @param written      the other players, whose names are written instead
 */
public record DiscordSettingsDto(boolean available, boolean connected, String webhookName, boolean inThread,
                                 Instant connectedAt, Instant lastPostedAt, Instant lastFailedAt, String lastFailure,
                                 Instant stoppedAt, DiscordOptions options, List<String> mentioned,
                                 List<String> written) {
}
