package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * A campaign summary shown to game masters on the administration page.
 *
 * @param ownerEmail the user who owns the campaign (see AccessControl.md), by their email or their name marked as no
 *                   email ({@code AppUser.label}), or null when nobody does
 * @param canOpen whether the caller may switch to the campaign and download it: its owner, or a superadmin
 */
public record AdminSessionDto(
        UUID id,
        String name,
        String joinCode,
        String gameMaster,
        long participantCount,
        long mapCount,
        long imageCount,
        Instant createdAt,
        String ownerEmail,
        boolean canOpen) {
}
