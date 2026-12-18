package se.eris.rrpg.remoterpg.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * A campaign's Discord channel: the webhook its GM connected, which the server posts to, and how posting has gone. The
 * token is a secret: it never leaves the server (see {@code dto.DiscordSettingsDto} for what the GM is told). At most
 * one for each campaign, gone with it.
 */
@Entity
@Table(name = "discord_link")
@Getter
@Setter
@NoArgsConstructor
public class DiscordLink {

    /** The campaign it posts for. */
    @Id
    private UUID sessionId;

    @Column(nullable = false)
    private String webhookId;

    /** The secret part of the webhook's link. */
    @Column(nullable = false)
    private String webhookToken;

    /** The thread of the channel it posts in; null for the channel itself. */
    private @Nullable String threadId;

    /** The webhook's name in Discord when it was connected, which tells the GM which one it is. */
    @Column(nullable = false)
    private String webhookName;

    @Column(nullable = false)
    private Instant connectedAt;

    private Instant lastPostedAt;

    private Instant lastFailedAt;

    /** Why the last message that failed did, for the GM; null when none has. */
    private @Nullable String lastFailure;

    /** When Discord said the webhook is gone (deleted in Discord); null while it takes messages. */
    private @Nullable Instant stoppedAt;

    public DiscordLink(UUID sessionId, DiscordWebhook webhook, String webhookName, Instant connectedAt) {
        this.sessionId = sessionId;
        this.webhookId = webhook.id();
        this.webhookToken = webhook.token();
        this.threadId = webhook.threadId();
        this.webhookName = webhookName;
        this.connectedAt = connectedAt;
    }

    /** The webhook it posts to. */
    public @NonNull DiscordWebhook webhook() {
        return new DiscordWebhook(webhookId, webhookToken, threadId);
    }
}
