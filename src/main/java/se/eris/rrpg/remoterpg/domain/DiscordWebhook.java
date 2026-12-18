package se.eris.rrpg.remoterpg.domain;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A Discord channel webhook, as the GM pastes its link: its id, its token (the secret part: anybody with it can post in
 * the channel) and, for a thread of the channel, the thread's id (null: the channel itself). Read from the link
 * Discord's Copy Webhook URL gives, of discord.com or discordapp.com and of Discord's test versions (ptb., canary.);
 * whatever host the link names, it is always posted to at Discord's own address ({@code service.DiscordClient}).
 * <p>
 * Its {@link #toString()} leaves the token out, so it can never end up in a log.
 */
public record DiscordWebhook(String id, String token, String threadId) {

    private static final Pattern LINK = Pattern.compile(
            "https://(?:(?:ptb|canary)\\.)?discord(?:app)?\\.com/api(?:/v\\d{1,2})?/webhooks/(\\d{1,25})/"
                    + "([A-Za-z0-9_-]{20,190})/?(\\?[^#\\s]*)?");
    private static final Pattern THREAD = Pattern.compile("[?&]thread_id=(\\d{1,25})(?:&|$)");

    /** The webhook of a link, or none when it is not a Discord webhook link. Spaces round it are fine. */
    public static @NonNull Optional<DiscordWebhook> parse(@Nullable String link) {
        if (link == null) {
            return Optional.empty();
        }
        Matcher matcher = LINK.matcher(link.strip());
        if (!matcher.matches()) {
            return Optional.empty();
        }
        String query = matcher.group(3);
        Matcher thread = query == null ? null : THREAD.matcher(query);
        String threadId = thread != null && thread.find() ? thread.group(1) : null;
        return Optional.of(new DiscordWebhook(matcher.group(1), matcher.group(2), threadId));
    }

    /** Without the token. */
    @Override
    public @NonNull String toString() {
        return "DiscordWebhook[" + id + (threadId == null ? "" : ", thread " + threadId) + "]";
    }
}
