package se.eris.rrpg.remoterpg.dto;

import org.jspecify.annotations.Nullable;

import java.time.Instant;
import java.util.UUID;

/**
 * A campaign summary shown to game masters on the administration page.
 *
 * @param ownerEmail the user who owns the campaign (see AccessControl.md), by their email or their name marked as no
 *                   email ({@code AppUser.label}), or null when nobody does
 * @param gameMaster the name of its first game master, or null when it has none
 * @param ownerLeftAt when its owner deleted their account and left it to those in it; null while it has one, or never
 *   had
 * @param canOpen whether the caller may switch to the campaign: its owner while they are approved, or a superadmin
 * @param canDownload whether they may download it: its owner, a superadmin, and any admin one that nobody owns
 */
public record AdminSessionDto(
        UUID id,
        String name,
        String joinCode,
        @Nullable String gameMaster,
        long participantCount,
        long mapCount,
        long imageCount,
        Instant createdAt,
        @Nullable String ownerEmail,
        @Nullable Instant ownerLeftAt,
        boolean canOpen,
        boolean canDownload) {
}
