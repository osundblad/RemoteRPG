package se.eris.rrpg.remoterpg.dto;

import java.time.Instant;
import java.util.UUID;

/**
 * A campaign summary shown to game masters on the administration page.
 *
 * @param ownerEmail the email of the user who owns the campaign (see AccessControl.md), or null when nobody does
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

    /** The same campaign, with whether the caller may switch to it and download it. */
    public AdminSessionDto withCanOpen(boolean open) {
        return new AdminSessionDto(id, name, joinCode, gameMaster, participantCount, mapCount, imageCount, createdAt,
                ownerEmail, open);
    }
}
